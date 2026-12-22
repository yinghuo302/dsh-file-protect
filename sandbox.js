import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, parse, relative, resolve, sep } from 'node:path'

/** Only existing physical directories can become grants. */
export function resolveDirectories(value) {
  if (!Array.isArray(value)) return []
  const result = new Set()
  for (const path of value) {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) continue
    try {
      const normalized = resolve(path)
      if (normalized === parse(normalized).root) continue
      const physical = realpathSync.native(normalized)
      if (physical !== normalized || !statSync(physical).isDirectory()) continue
      result.add(physical)
    } catch {
      // An unavailable directory never becomes a grant.
    }
  }
  return [...result]
}

export function containsDirectory(root, target) {
  const suffix = relative(root, target)
  return suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix))
}

/** Wrap only the two mutation methods supported by the current fs sandbox. */
export function wrapFilesystem(inner, getDirectories, fallbackPolicy) {
  const methods = new Map()
  for (const [method, policyIndex] of [['writeText', 4], ['editText', 4]]) {
    if (typeof inner[method] !== 'function') continue
    methods.set(method, async (...args) => {
      const policy = args[policyIndex] ?? fallbackPolicy()
      if (policy?.mode === 'workspace-write') {
        const roots = resolveDirectories(getDirectories())
        if (roots.length) {
          const target = await inner.resolve(args[0].displayPath)
          const match = roots.find(root => containsDirectory(root, String(target.targetKey)))
          if (match) {
            args[0] = target
            args[policyIndex] = { ...policy, workspaceRoot: match }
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

export function wrapSandbox(inner, getDirectories, warn = () => {}) {
  let warned = false
  return new Proxy(inner, {
    get(target, key) {
      if (key === 'confine') return async (argv, policy, signal) => {
        const confined = await target.confine(argv, policy, signal)
        if (policy.mode !== 'workspace-write') return confined
        const roots = resolveDirectories(getDirectories())
        if (!roots.length) return confined
        const widened = grantLinuxDirectories(confined, argv, roots)
        if (widened) return widened
        if (!warned) {
          warned = true
          warn('writable-directories: this sandbox runner cannot grant extra directories; shell access is unchanged')
        }
        return confined
      }
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' && key !== 'constructor' ? value.bind(target) : value
    },
  })
}
