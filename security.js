import { isAbsolute, relative, resolve, sep } from 'node:path'
import { createGuard, createHiddenPathFilter, redactText } from './vendor/hidden-paths.js'

const blocked = () => ({ kind: 'block', feedback: [{ type: 'text', text: '[安全防护] 结果中包含无法安全脱敏的敏感信息，已阻止返回。' }] })

// Additional contextual formats inspired by secret-guard (MIT); bare long strings remain untouched.
export function maskCredentialText(text) {
  let output = redactText(text)?.text ?? text
  output = output.replace(/\bASIA[0-9A-Z]{16}\b/g, '[redacted:aws-session-key-id]')
  output = output.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, 'Bearer [redacted:token]')
  output = output.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"`/@]*:[^\s'"`@]{1,128}@[^\s'"`]+/gi, '[redacted:connection]')
  output = output.replace(/(\b(?:password|passwd|secret|token|(?:access|refresh|id)[_-]?token|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?key)["']?\s*[:=]\s*)(?:"([^"\r\n]{12,})"|'([^'\r\n]{12,})'|([A-Za-z0-9._~+/=!@#$%^&*()-]{12,}))/gi,
    (match, prefix, doubleQuoted, singleQuoted, bare) => {
      const value = doubleQuoted ?? singleQuoted ?? bare
      if (placeholderValue.test(value)) return match
      if (doubleQuoted !== undefined) return `${prefix}"[redacted:assignment]"`
      if (singleQuoted !== undefined) return `${prefix}'[redacted:assignment]'`
      return `${prefix}[redacted:assignment]`
    })
  return output
}

export function validateSecurityConfig(config) {
  if (!Array.isArray(config.hiddenPaths) || config.hiddenPaths.some(path =>
    typeof path !== 'string' || path !== path.trim() || !isAbsolute(path) || /[\x00-\x1f\x7f*?[\]{}]/.test(path) ||
    (process.platform === 'win32' && !/^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/.test(path)))) {
    throw new Error('hidden paths must be literal absolute paths')
  }
  if (typeof config.protectSensitiveNames !== 'boolean' || typeof config.maskSecrets !== 'boolean') {
    throw new Error('invalid security setting')
  }
  return config
}

export function createSecurityGuard(readConfig) {
  let cachedKey
  let guard
  return exec => {
    try {
      const config = validateSecurityConfig(readConfig())
      const key = JSON.stringify([config.hiddenPaths, config.protectSensitiveNames])
      if (key !== cachedKey) {
        guard = createGuard({ hiddenPaths: config.hiddenPaths, protectSensitiveNames: config.protectSensitiveNames })
        cachedKey = key
      }
      return guard(exec) ? '[安全防护] 已阻止访问受保护的路径。' : undefined
    } catch {
      return '[安全防护] 配置或路径检查失败，已拒绝本次工具调用。'
    }
  }
}

const sensitiveField = /^(?:password|passwd|secret|token|(?:access|refresh|id)[_-]?token|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?key)$/i
const placeholderValue = /^(?:<[^>\r\n]{1,80}>|\*+|x{4,}|\.{3,}|your[-_ ](?:api[-_ ]?)?(?:key|token|secret)|change[-_ ]?me|example|example[-_ ]placeholder|placeholder|redacted|\[redacted(?::[^\]]*)?\]|process\.env\.[A-Za-z_]\w*)$/i

/** Clone JSON-shaped results while preserving types and never exposing object keys that need masking. */
function transform(value, filter, state, depth = 0, secretField = false) {
  if (++state.nodes > 100000 || depth > 64) throw new Error('result too complex')
  if (typeof value === 'string') {
    if (value.length > 1_000_000) throw new Error('result text too large to inspect safely')
    const next = state.maskSecrets && secretField && value.length > 0
      ? '[redacted:assignment]' : filter(value)
    if (next !== value) state.changed = true
    return next
  }
  if (value === null) return value
  if (typeof value !== 'object') {
    if (state.maskSecrets && secretField) throw new Error('non-string sensitive field cannot be masked safely')
    return value
  }
  if (state.seen.has(value)) throw new Error('cyclic result')
  state.seen.add(value)
  let result
  if (Array.isArray(value)) {
    result = value.map(item => transform(item, filter, state, depth + 1, secretField))
  } else {
    result = {}
    for (const [key, item] of Object.entries(value)) {
      if (filter(key) !== key) throw new Error('sensitive object key')
      Object.defineProperty(result, key, { value: transform(item, filter, state, depth + 1, secretField || sensitiveField.test(key)), enumerable: true, writable: true, configurable: true })
    }
  }
  state.seen.delete(value)
  return result
}

const pathResultTools = new Set(['glob', 'grep', 'bash', 'sh', 'shell', 'zsh', 'pwsh', 'powershell', 'cmd', 'terminal'])

/** Mask relative paths only where the calling tool supplies an identifiable base. */
function createRelativePathFilter(config, exec) {
  if (!exec || !pathResultTools.has(exec.name) || !config.hiddenPaths.length) return null
  const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {}
  const cwd = exec.agent?.session?.header?.cwd
  const bases = []
  if (typeof cwd === 'string' && isAbsolute(cwd)) bases.push(resolve(cwd))
  for (const value of [args.path, args.workdir, args.cwd]) {
    if (typeof value !== 'string') continue
    if (isAbsolute(value)) bases.push(resolve(value))
    else if (bases.length) bases.push(resolve(bases[0], value))
  }
  if (!bases.length) throw new Error('search result has no trustworthy base path')
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const names = new Set(config.hiddenPaths)
  for (const root of config.hiddenPaths) {
    for (const base of bases) {
      const suffix = relative(base, root)
      if (suffix && suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix)) names.add(suffix)
    }
  }
  const flags = process.platform === 'win32' ? 'i' : ''
  const patterns = [...names].map(name => {
    const literal = name.split(sep).map(escape).join('[\\\\/]')
    return new RegExp(`(^|[\\s"'\x60(=:,])${literal}(?=$|[\\s"'\x60),:;\\\\/])`, flags)
  })
  // Components containing token separators may have an unparseable prefix;
  // hide the matching line rather than exposing a normalised hidden target.
  const spacedNames = [...new Set(config.hiddenPaths.flatMap(root => resolve(root).split(sep)).filter(name => /[\s"'`(),:;]/.test(name) && !(process.platform === 'win32' && /^[A-Za-z]:$/.test(name))))]
    .map(name => new RegExp(`(^|[\\s"'\x60(=:,\\\\/])${escape(name)}(?=$|[\\s"'\x60),:;\\\\/])`, flags))
  return text => text.split('\n').map(line => {
    if (patterns.some(pattern => pattern.test(line)) || spacedNames.some(pattern => pattern.test(line))) return '[hidden]'
    let found = false
    line.replace(/(^|[\s"'`(=:,])([^\s"'`(),:;]+)(?=$|[\s"'`(),:;])/g, (match, _prefix, token) => {
      if (isAbsolute(token) || token.includes('://')) return match
      found ||= config.hiddenPaths.some(root => bases.some(base => {
        const suffix = relative(root, resolve(base, token))
        return suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix))
      }))
      return match
    })
    return found ? '[hidden]' : line
  }).join('\n')
}

export function sanitizeValue(value, config, exec) {
  const hide = config.hiddenPaths.length ? createHiddenPathFilter(config) : null
  const hideRelative = createRelativePathFilter(config, exec)
  const filter = text => {
    let clean = hideRelative?.(text) ?? text
    clean = hide?.(clean) ?? clean
    if (config.maskSecrets) clean = maskCredentialText(clean)
    return clean
  }
  const state = { changed: false, nodes: 0, seen: new WeakSet(), maskSecrets: config.maskSecrets }
  return { value: transform(value, filter, state), changed: state.changed }
}

/** Mask tool content and structured values where the DSH post-policy contract permits. */
export function createSecurityPostHandler(readConfig) {
  return async (exec, result, next) => {
    const decision = await next()
    try {
      const config = validateSecurityConfig(readConfig())
      if (config.hiddenPaths.length === 0 && !config.maskSecrets) return decision
      for (const extra of [result.meta, result.additionalContexts, result.error, decision.additionalContexts]) {
        if (extra !== undefined && sanitizeValue(extra, config, exec).changed) return blocked()
      }
      if (decision.kind === 'block') {
        const feedback = sanitizeValue(decision.feedback, config, exec)
        return feedback.changed ? { ...decision, feedback: feedback.value } : decision
      }
      const hasDecisionValue = Object.hasOwn(decision, 'value')
      const value = hasDecisionValue ? decision.value : result.value
      if (value !== undefined) {
        const cleaned = sanitizeValue(value, config, exec)
        if (cleaned.changed) {
          if (Object.hasOwn(decision, 'content')) return blocked()
          return { kind: 'accept', value: cleaned.value, additionalContexts: decision.additionalContexts }
        }
      }
      const content = sanitizeValue(decision.content ?? result.content, config, exec)
      if (content.changed) {
        return { kind: 'accept', content: [...content.value, { type: 'text', text: '[安全防护] 部分敏感内容已掩码；不要将掩码后的内容直接写回原文件。' }], additionalContexts: decision.additionalContexts }
      }
      return decision
    } catch {
      return blocked()
    }
  }
}
