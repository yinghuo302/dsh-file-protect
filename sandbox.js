// Grant translation adapted from dsh-extra-paths, Copyright (c) 2026 0x7a76, MIT.
import { realpathSync, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { grantWindowsDirectories } from './windows-profile.js'

/** Scope grants to the exact session workspace, never to a parent or child workspace. */
export function selectWritableRoots(globalRoots, entries, workspaceRoot, platform = process.platform, options = {}) {
  const result = Array.isArray(globalRoots) ? [...globalRoots] : []
  const paths = platform === 'win32' ? win32 : posix
  const normalize = value => {
    if (typeof value !== 'string' || !paths.isAbsolute(value) || /[\x00-\x1f\x7f]/.test(value)) return undefined
    let normalized = paths.resolve(value)
    if (platform === 'win32') {
      if (!/^[a-z]:[\\/]/i.test(normalized)) return undefined
      try { normalized = paths.resolve((options.realpath ?? realpathSync.native)(normalized)) } catch { return undefined }
      if (!/^[a-z]:[\\/]/i.test(normalized)) return undefined
      return normalized.toLowerCase()
    }
    return normalized
  }
  const workspace = normalize(workspaceRoot)
  if (!workspace || !Array.isArray(entries)) return result
  const matches = entries.filter(entry => entry && normalize(entry.workspace) === workspace)
  // Ambiguous configurations fail closed rather than silently combining grants.
  if (matches.length === 1 && Array.isArray(matches[0].roots)) result.push(...matches[0].roots)
  return result
}

/** Only existing physical directories can become grants. */
export function resolveDirectories(value, options = {}) {
  if (!Array.isArray(value)) return []
  const platform = options.platform ?? process.platform
  const paths = platform === 'win32' ? win32 : posix
  const realpath = options.realpath ?? realpathSync.native
  const stat = options.stat ?? statSync
  const key = value => platform === 'win32' ? value.toLowerCase() : value
  const result = new Map()
  for (const path of value) {
    if (typeof path !== 'string' || !paths.isAbsolute(path) || /[\x00-\x1f\x7f]/.test(path)) continue
    // Namespace-prefixed paths have different Win32 parsing and are not accepted.
    if (platform === 'win32' && (/^(?:\\\\[?.]\\)/.test(path) || !/^(?:[a-zA-Z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+(?:[\\/]|$))/.test(path))) continue
    try {
      const normalized = paths.resolve(path)
      if (key(normalized) === key(paths.parse(normalized).root)) continue
      const physical = realpath(normalized)
      if (key(physical) !== key(normalized) || !stat(physical).isDirectory()) continue
      result.set(key(physical), physical)
    } catch {
      // An unavailable directory never becomes a grant.
    }
  }
  return [...result.values()]
}

export function containsDirectory(root, target, platform = process.platform) {
  const paths = platform === 'win32' ? win32 : posix
  const suffix = paths.relative(root, target)
  return suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${paths.sep}`) && !paths.isAbsolute(suffix))
}

/** Wrap only the two mutation methods supported by the current fs sandbox. */
export function wrapFilesystem(inner, getDirectories, fallbackPolicy, pathOptions = {}) {
  const methods = new Map()
  for (const [method, policyIndex] of [['writeText', 4], ['editText', 4]]) {
    if (typeof inner[method] !== 'function') continue
    methods.set(method, async (...args) => {
      const policy = args[policyIndex] ?? fallbackPolicy()
      if (policy?.mode === 'workspace-write') {
        const roots = resolveDirectories(getDirectories(policy), pathOptions)
        if (roots.length) {
          const target = await inner.resolve(args[0].displayPath)
          const current = resolveDirectories(getDirectories(policy), pathOptions)
          const key = root => (pathOptions.platform ?? process.platform) === 'win32' ? root.toLowerCase() : root
          const allowed = new Set(current.map(key))
          const match = roots.find(root => allowed.has(key(root)) && containsDirectory(root, String(target.targetKey), pathOptions.platform))
          if (match) {
            args[0] = target
            const { additionalWritableRoots: _callerRoots, ...base } = policy
            args[policyIndex] = { ...base, mode: 'workspace-write', workspaceRoot: match }
          }
        }
      }
      return inner[method](...args)
    })
  }
  const bound = new Map()
  return new Proxy(inner, {
    get(target, key) {
      if (methods.has(key)) return methods.get(key)
      const value = Reflect.get(target, key, target)
      if (typeof value !== 'function' || key === 'constructor') return value
      if (!bound.has(key)) bound.set(key, value.bind(target))
      return bound.get(key)
    },
  })
}

function linuxProfileOptions(head, dialect) {
  const arity = dialect === 'bwrap'
    ? { '--ro-bind': 2, '--bind': 2, '--dev': 1, '--proc': 1, '--tmpfs': 1, '--unshare-pid': 0, '--die-with-parent': 0 }
    : { '--ro': 1, '--rw': 1 }
  const flags = new Set()
  for (let index = 1; index < head.length;) {
    const flag = head[index++]
    if (!Object.hasOwn(arity, flag)) return undefined
    flags.add(flag)
    for (let offset = 0; offset < arity[flag]; offset++) {
      if (typeof head[index] !== 'string' || !posix.isAbsolute(head[index])) return undefined
      index++
    }
  }
  return flags
}

/** Add grants only to a recognised Linux runner, before the command separator. */
export function grantLinuxDirectories(confined, original, roots, platform = process.platform) {
  if (platform !== 'linux' || !roots.length) return undefined
  const argv = confined.argv
  const boundary = argv.length - original.length - 1
  if (boundary < 1 || argv[boundary] !== '--') return undefined
  if (original.some((part, index) => argv[boundary + 1 + index] !== part)) return undefined
  const head = argv.slice(0, boundary)
  let grants
  const dialect = posix.basename(head[0])
  const flags = dialect === 'bwrap' || dialect === 'landlock-run' ? linuxProfileOptions(head, dialect) : undefined
  if (dialect === 'bwrap' && flags?.has('--unshare-pid') && head[1] === '--ro-bind' && head[2] === '/' && head[3] === '/') {
    grants = roots.flatMap(root => ['--bind', root, root])
  } else if (dialect === 'landlock-run' && flags?.has('--rw') && head[1] === '--ro' && head[2] === '/') {
    grants = roots.flatMap(root => ['--rw', root])
  } else {
    return undefined
  }
  return { ...confined, argv: [...head, ...grants, ...argv.slice(boundary)] }
}

/** Add Seatbelt write rules only to the known sandbox-exec profile shape. */
export function grantSeatbeltDirectories(confined, original, roots, platform = process.platform) {
  if (platform !== 'darwin' || !roots.length) return undefined
  const argv = confined.argv
  const boundary = argv.length - original.length - 1
  if (boundary < 3 || argv[boundary] !== '--' || posix.basename(argv[0]) !== 'sandbox-exec' || argv[1] !== '-p' || !argv[2]?.startsWith('(version 1)')) return undefined
  if (original.some((part, index) => argv[boundary + 1 + index] !== part)) return undefined
  const forms = roots.map(root => {
    const quoted = root.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
    return ` (allow file-write* (subpath "${quoted}"))`
  }).join('')
  const next = [...argv]
  next[2] += forms
  return { ...confined, argv: next }
}

function windowsUnavailable(message) {
  const error = new Error(message)
  error.name = 'SandboxUnavailableError'
  error.code = 'SANDBOX_UNAVAILABLE'
  return error
}

export function wrapSandbox(inner, getDirectories, warn = () => {}, windowsEnabled = () => false, pathOptions = {}) {
  let warned = false
  const platform = pathOptions.platform ?? process.platform
  return new Proxy(inner, {
    get(target, key) {
      if (key === 'confine') return (argv, policy, signal) => {
        const initial = policy.mode === 'workspace-write' ? getDirectories(policy) : []
        const initialRoots = Array.isArray(initial) ? [...initial] : []
        const enabledAtStart = policy.mode === 'workspace-write' && platform === 'win32' && windowsEnabled()
        if (enabledAtStart) {
          if (initialRoots.some(root => typeof root === 'string' && /^[\\/]{2}/.test(root)) || typeof policy.workspaceRoot !== 'string' || !/^[a-z]:[\\/]/i.test(policy.workspaceRoot)) {
            throw windowsUnavailable('writable-directories: Windows shell does not support UNC or device paths as writable roots or workspace')
          }
          let physicalWorkspace
          try { physicalWorkspace = (pathOptions.realpath ?? realpathSync.native)(policy.workspaceRoot) }
          catch { throw windowsUnavailable('writable-directories: Windows workspace cannot be resolved to a physical directory') }
          if (typeof physicalWorkspace !== 'string' || !/^[a-z]:[\\/]/i.test(physicalWorkspace)) {
            throw windowsUnavailable('writable-directories: Windows shell does not support UNC or device paths as writable roots or workspace')
          }
        }
        const initialPhysical = resolveDirectories(initialRoots, pathOptions)
        const widen = confined => {
          if (policy.mode !== 'workspace-write') return confined
          const current = getDirectories(policy)
          const configuredRoots = Array.isArray(current) ? initialRoots.filter(root => current.includes(root)) : []
          const key = path => platform === 'win32' ? path.toLowerCase() : path
          const initialKeys = new Set(initialPhysical.map(key))
          const roots = resolveDirectories(configuredRoots, pathOptions).filter(path => initialKeys.has(key(path)))
          if (!roots.length) {
            if (enabledAtStart && windowsEnabled() && configuredRoots.length && !warned) {
              warned = true
              warn('writable-directories: no configured extra directory is a valid existing physical directory')
            }
            return confined
          }
          const windows = enabledAtStart && windowsEnabled()
          if (windows && roots.some(root => !/^[a-z]:[\\/]/i.test(root))) {
            throw windowsUnavailable('writable-directories: Windows shell does not support UNC or device paths as writable roots')
          }
          const widened = grantLinuxDirectories(confined, argv, roots, platform) ?? grantSeatbeltDirectories(confined, argv, roots, platform) ?? (windows ? grantWindowsDirectories(confined, argv, roots, policy, platform, pathOptions) : undefined)
          if (widened) return widened
          if (windows) {
            const error = new Error('writable-directories: unsupported Windows sandbox runner or profile; refusing to start without the configured extra directories')
            error.name = 'SandboxUnavailableError'
            error.code = 'SANDBOX_UNAVAILABLE'
            throw error
          }
          if (!warned) {
            warned = true
            warn('writable-directories: this sandbox runner cannot grant extra directories; shell access is unchanged')
          }
          return confined
        }
        const result = target.confine(argv, policy, signal)
        return result && typeof result.then === 'function' ? Promise.resolve(result).then(widen) : widen(result)
      }
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' && key !== 'constructor' ? value.bind(target) : value
    },
  })
}
