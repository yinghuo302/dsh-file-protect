import { isAbsolute, posix, relative, resolve, sep, win32 } from 'node:path'
import { ALLOW_BASENAMES, DEFAULT_DIR_SEGMENTS, DEFAULT_NAME_RULES, REDACTION_PATTERNS, createGuard, createHiddenPathFilter, redactText } from './vendor/hidden-paths.js'

const blocked = (rules = []) => ({ kind: 'block', feedback: [{ type: 'text', text: `[安全防护] 结果中包含无法安全脱敏的敏感信息，已阻止返回。${rules.length ? `（规则：${rules.join('、')}）` : ''}` }] })
class SensitiveResultError extends Error {
  constructor(message, rules) { super(message); this.rules = rules }
}

const sensitiveField = /^(?:password|passwd|secret|token|(?:access|refresh|id)[_-]?token|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?key)$/i
const placeholderValue = /^(?:<[^>\r\n]{1,80}>|\*+|x{4,}|\.{3,}|your[-_ ](?:api[-_ ]?)?(?:key|token|secret)|change[-_ ]?me|example|example[-_ ]placeholder|placeholder|redacted|\[redacted(?::[^\]]*)?\]|process\.env\.[A-Za-z_]\w*)$/i
const contextualRules = [
  { id: 'aws-session-key-id', re: /\bASIA[0-9A-Z]{16}\b/g },
  { id: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  { id: 'connection-url', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s'"`/@]*:[^\s'"`@]{1,128}@[^\s'"`]+/gi },
  { id: 'credential-assignment', re: /(\b(?:password|passwd|secret|token|(?:access|refresh|id)[_-]?token|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?key)["']?\s*[:=]\s*)(?:"([^"\r\n]{12,})"|'([^'\r\n]{12,})'|([A-Za-z0-9._~+/=!@#$%^&*()-]{12,}))/gi },
]

export const SECURITY_RULE_CATALOG = Object.freeze({
  names: DEFAULT_NAME_RULES.map(({ id, match, reason }) => ({ id, match, reason, kind: 'basename' })),
  directories: DEFAULT_DIR_SEGMENTS.map(({ id, match, reason }) => ({ id, match, reason, kind: 'directory' })),
  allows: ALLOW_BASENAMES.map(match => ({ id: `allow:${match}`, match, reason: 'example basename exception', kind: 'allow' })),
  heuristics: [
    { id: 'glob-expansion', match: 'glob prefix may reach protected basename', reason: 'conservative glob scan', kind: 'heuristic' },
    { id: 'custom-glob', match: 'wildcard selector while custom name or directory rules exist', reason: 'conservatively blocks broad selectors; content search patterns are excluded', kind: 'heuristic' },
  ],
  masks: [
    { id: 'private-key-block', match: '/-----BEGIN[A-Z ]*PRIVATE KEY-----/g … /-----END[A-Z ]*PRIVATE KEY-----/g', reason: 'An unfinished block is masked to the end of the text.', kind: 'mask' },
    ...REDACTION_PATTERNS.map(({ id, re }) => ({ id, match: re.toString(), kind: 'mask' })),
    ...contextualRules.map(({ id, re }) => ({ id, match: re.toString(), ...(id === 'credential-assignment' ? { exclusions: placeholderValue.toString() } : {}), kind: 'mask' })),
    { id: 'structured-sensitive-field', match: sensitiveField.toString(), reason: 'Nested nonempty strings are masked; non-string values (except null) block the result.', kind: 'structured' },
  ],
})

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function createMasker(config = {}, onRule = () => {}) {
  const disabled = new Set(config.disabledMaskRuleIds ?? [])
  const prefixes = (config.customMaskPrefixes ?? []).map(({ prefix, minSuffix }, index) => ({ id: `custom-mask-${index}`, re: new RegExp(`(^|[^A-Za-z0-9_])${escapeRegex(prefix)}[A-Za-z0-9_-]{${minSuffix},}`, 'g') }))
  return text => {
    const standard = redactText(text, { disabledMaskRuleIds: [...disabled] })
    if (standard) for (const id of Object.keys(standard.kinds)) onRule(id)
    let output = standard?.text ?? text
    const replace = (id, re, replacement) => {
      if (disabled.has(id)) return
      const next = output.replace(re, replacement)
      if (next !== output) onRule(id)
      output = next
    }
    replace('aws-session-key-id', contextualRules[0].re, '[redacted:aws-session-key-id]')
    replace('bearer-token', contextualRules[1].re, 'Bearer [redacted:token]')
    replace('connection-url', contextualRules[2].re, '[redacted:connection]')
    replace('credential-assignment', contextualRules[3].re,
      (match, prefix, doubleQuoted, singleQuoted, bare) => {
        const value = doubleQuoted ?? singleQuoted ?? bare
        if (placeholderValue.test(value)) return match
        if (doubleQuoted !== undefined) return `${prefix}"[redacted:assignment]"`
        if (singleQuoted !== undefined) return `${prefix}'[redacted:assignment]'`
        return `${prefix}[redacted:assignment]`
      })
    for (const pattern of prefixes) {
      const next = output.replace(pattern.re, (_match, before) => `${before}[redacted:custom-prefix]`)
      if (next !== output) onRule(pattern.id)
      output = next
    }
    return output
  }
}

// Bare long strings remain untouched unless the user configures a literal prefix.
export function maskCredentialText(text, config = {}) {
  return createMasker(config)(text)
}

export function validNameException(path, platform = process.platform) {
  const paths = platform === 'win32' ? win32 : posix
  if (typeof path !== 'string' || path !== path.trim() || !paths.isAbsolute(path) || /[\x00-\x1f\x7f*?\[\]{}]/.test(path) || /(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(path)) return false
  if (platform === 'win32' && (/^(?:\\\\[?.]\\)/.test(path) || !/^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/.test(path))) return false
  const normalized = paths.resolve(path)
  return paths.parse(normalized).root !== normalized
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
  const array = (key, maximum) => {
    const value = config[key] === undefined ? [] : config[key]
    if (!Array.isArray(value) || value.length > maximum) throw new Error(`invalid ${key}`)
    return value
  }
  const disabledNameRuleIds = array('disabledNameRuleIds', 128)
  const disabledMaskRuleIds = array('disabledMaskRuleIds', 128)
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9:._-]{1,80}$/.test(id)
  if (![...disabledNameRuleIds, ...disabledMaskRuleIds].every(validId)) throw new Error('invalid disabled rule id')
  const knownNameIds = new Set([...SECURITY_RULE_CATALOG.names, ...SECURITY_RULE_CATALOG.directories, ...SECURITY_RULE_CATALOG.allows, ...SECURITY_RULE_CATALOG.heuristics].map(rule => rule.id))
  const knownMaskIds = new Set(SECURITY_RULE_CATALOG.masks.map(rule => rule.id))
  if (disabledNameRuleIds.some(id => !knownNameIds.has(id)) || disabledMaskRuleIds.some(id => !knownMaskIds.has(id))) throw new Error('unknown disabled rule id')
  const extraNameRules = array('extraNameRules', 64)
  if (extraNameRules.some(rule => typeof rule !== 'string' || rule !== rule.trim() || !rule || rule.length > 128 || /[\\/\x00-\x1f\x7f?\[\]{}]/.test(rule) || (rule.match(/\*/g) ?? []).length > 1 || rule === '*')) throw new Error('invalid filename rule')
  const extraDirSegments = array('extraDirSegments', 64)
  if (extraDirSegments.some(rule => typeof rule !== 'string' || rule !== rule.trim() || !rule || rule.length > 128 || rule === '.' || rule === '..' || /[\\/\x00-\x1f\x7f*?\[\]{}]/.test(rule))) throw new Error('invalid directory rule')
  const nameAllowPaths = array('nameAllowPaths', 64)
  if (nameAllowPaths.some(path => !validNameException(path))) throw new Error('invalid name exception path')
  const customMaskPrefixes = array('customMaskPrefixes', 32)
  if (customMaskPrefixes.some(rule => !rule || typeof rule !== 'object' || Array.isArray(rule) || Object.keys(rule).some(key => key !== 'prefix' && key !== 'minSuffix') || typeof rule.prefix !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(rule.prefix) || !/[A-Za-z]/.test(rule.prefix) || !Number.isSafeInteger(rule.minSuffix) || rule.minSuffix < 4 || rule.minSuffix > 128)) throw new Error('invalid custom mask prefix')
  return { ...config, disabledNameRuleIds, disabledMaskRuleIds, extraNameRules, extraDirSegments, nameAllowPaths, customMaskPrefixes }
}

export function createSecurityGuard(readConfig) {
  let cachedKey
  let guard
  return exec => {
    try {
      const config = validateSecurityConfig(readConfig())
      const key = JSON.stringify([config.hiddenPaths, config.protectSensitiveNames, config.disabledNameRuleIds, config.extraNameRules, config.extraDirSegments, config.nameAllowPaths])
      if (key !== cachedKey) {
        guard = createGuard({
          hiddenPaths: config.hiddenPaths, protectSensitiveNames: config.protectSensitiveNames, structuredResult: true,
          disabledNameRuleIds: config.disabledNameRuleIds, nameAllowPaths: config.nameAllowPaths,
          extraNameRules: config.protectSensitiveNames ? config.extraNameRules : [],
          extraDirSegments: config.protectSensitiveNames ? config.extraDirSegments : [],
        })
        cachedKey = key
      }
      const verdict = guard(exec)
      if (!verdict) return undefined
      const id = typeof verdict === 'object' && verdict !== null ? verdict.ruleId : undefined
      const known = new Set([...SECURITY_RULE_CATALOG.names, ...SECURITY_RULE_CATALOG.directories, ...SECURITY_RULE_CATALOG.heuristics].map(rule => rule.id))
      if (id === 'hidden-path' || id === 'hidden-glob' || (typeof id === 'string' && (known.has(id) || /^custom-(?:dir-)?[0-9]{1,2}$/.test(id)))) return `[安全防护] 已阻止访问受保护的路径（规则：${id}）；可在设置中查看规则。`
      return '[安全防护] 已阻止访问受保护的路径。'
    } catch {
      return '[安全防护] 配置或路径检查失败，已拒绝本次工具调用。'
    }
  }
}

/** Clone JSON-shaped results while preserving types and never exposing object keys that need masking. */
function transform(value, filter, state, depth = 0, secretField = false) {
  if (++state.nodes > 100000 || depth > 64) throw new Error('result too complex')
  if (typeof value === 'string') {
    if (value.length > 1_000_000) throw new Error('result text too large to inspect safely')
    const protectedField = state.maskStructured && secretField && value.length > 0
    const next = protectedField ? '[redacted:assignment]' : filter(value)
    if (protectedField) state.ruleIds.add('structured-sensitive-field')
    if (next !== value) state.changed = true
    return next
  }
  if (value === null) return value
  if (typeof value !== 'object') {
    if (state.maskStructured && secretField) throw new SensitiveResultError('non-string sensitive field cannot be masked safely', ['structured-sensitive-field'])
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
      if (key.length > 1_000_000) throw new Error('object key too large to inspect safely')
      if (filter(key) !== key) throw new SensitiveResultError('sensitive object key', [...state.ruleIds])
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
  const ruleIds = new Set()
  const mask = config.maskSecrets ? createMasker(config, id => ruleIds.add(id)) : null
  const filter = text => {
    let clean = hideRelative?.(text) ?? text
    clean = hide?.(clean) ?? clean
    if (clean !== text) ruleIds.add('hidden-path')
    if (mask) clean = mask(clean)
    return clean
  }
  const state = { changed: false, nodes: 0, seen: new WeakSet(), ruleIds, maskStructured: config.maskSecrets && !(config.disabledMaskRuleIds ?? []).includes('structured-sensitive-field') }
  const cleaned = transform(value, filter, state)
  return ruleIds.size ? { value: cleaned, changed: state.changed, rules: [...ruleIds] } : { value: cleaned, changed: state.changed }
}

/** Mask tool content and structured values where the DSH post-policy contract permits. */
export function createSecurityPostHandler(readConfig) {
  return async (exec, result, next) => {
    const decision = await next()
    try {
      const config = validateSecurityConfig(readConfig())
      if (config.hiddenPaths.length === 0 && !config.maskSecrets) return decision
      for (const extra of [result.meta, result.additionalContexts, result.error, decision.additionalContexts]) {
        if (extra !== undefined) {
          const cleaned = sanitizeValue(extra, config, exec)
          if (cleaned.changed) return blocked(cleaned.rules)
        }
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
          if (Object.hasOwn(decision, 'content')) return blocked(cleaned.rules)
          return { kind: 'accept', value: cleaned.value, additionalContexts: decision.additionalContexts }
        }
      }
      const content = sanitizeValue(decision.content ?? result.content, config, exec)
      if (content.changed) {
        const detail = content.rules?.length ? `（规则：${content.rules.join('、')}）` : ''
        return { kind: 'accept', content: [...content.value, { type: 'text', text: `[安全防护] 部分敏感内容已掩码${detail}；不要将掩码后的内容直接写回原文件。` }], additionalContexts: decision.additionalContexts }
      }
      return decision
    } catch (error) {
      return blocked(error instanceof SensitiveResultError ? error.rules : [])
    }
  }
}
