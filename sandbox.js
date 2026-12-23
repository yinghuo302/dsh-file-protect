// Grant translation adapted from dsh-extra-paths, Copyright (c) 2026 0x7a76, MIT.
import { realpathSync, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { grantWindowsDirectories } from './windows-profile.js'

/** Scope grants to the exact session workspace, never to a parent or child workspace. */
export function selectWritableRoots(globalRoots, entries, workspaceRoot, platform = process.platform) {
  const result = Array.isArray(globalRoots) ? [...globalRoots] : []
  const paths = platform === 'win32' ? win32 : posix
  const normalize = value => {
    if (typeof value !== 'string' || !paths.isAbsolute(value) || /[\x00-\x1f\x7f]/.test(value)) return undefined
    const normalized = paths.resolve(value)
    return platform === 'win32' ? normalized.toLowerCase() : normalized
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
          const match = roots.find(root => containsDirectory(root, String(target.targetKey), pathOptions.platform))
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

/** Add grants only to a recognised Linux runner, before the command separator. */
export function grantLinuxDirectories(confined, original, roots, platform = process.platform) {
  if (platform !== 'linux' || !roots.length) return undefined
  const argv = confined.argv
  const boundary = argv.length - original.length - 1
  if (boundary < 1 || argv[boundary] !== '--') return undefined
  if (original.some((part, index) => argv[boundary + 1 + index] !== part)) return undefined
  const head = argv.slice(0, boundary)
  let grants
  if (head.includes('--ro-bind') && head.includes('--unshare-pid')) {
    grants = roots.flatMap(root => ['--bind', root, root])
  } else if (head.includes('--ro') && head.includes('--rw')) {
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

export function wrapSandbox(inner, getDirectories, warn = () => {}, windowsEnabled = () => false, pathOptions = {}) {
  let warned = false
  const platform = pathOptions.platform ?? process.platform
  return new Proxy(inner, {
    get(target, key) {
      if (key === 'confine') return (argv, policy, signal) => {
        const widen = confined => {
          if (policy.mode !== 'workspace-write') return confined
          const configuredRoots = getDirectories(policy)
          const roots = resolveDirectories(configuredRoots, pathOptions)
          if (!roots.length) {
            if (platform === 'win32' && windowsEnabled() && Array.isArray(configuredRoots) && configuredRoots.length && !warned) {
              warned = true
              warn('writable-directories: no configured extra directory is a valid existing physical directory')
            }
            return confined
          }
          const windows = platform === 'win32' && windowsEnabled()
          const widened = grantLinuxDirectories(confined, argv, roots, platform) ?? grantSeatbeltDirectories(confined, argv, roots, platform) ?? (windows ? grantWindowsDirectories(confined, argv, roots, policy, platform) : undefined)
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
