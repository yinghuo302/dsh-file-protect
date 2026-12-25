import z from '@deepseek-ai/schemastery'
import { selectWritableRoots, wrapFilesystem } from './sandbox.js'
import { SECURITY_RULE_CATALOG, createSecurityGuard, createSecurityPostHandler } from './security.js'

export const name = 'writable-directories'
export const inject = ['sandboxPolicy']
export const Config = z.object({
  writableRoots: z.array(z.string()).default([]).volatile(),
  workspaceRoots: z.array(z.object({ workspace: z.string(), roots: z.array(z.string()) })).default([]).volatile(),
  windowsShellExperimental: z.boolean().default(false).volatile(),
  // The Host schema supplies path style without relying on the browser OS.
  hiddenPaths: z.array(z.string()).default([]).volatile().description(`Host path style: ${process.platform === 'win32' ? 'win32' : 'posix'}`),
  protectSensitiveNames: z.boolean().default(true).volatile(),
  maskSecrets: z.boolean().default(true).volatile(),
  // Catalog is Host-owned metadata, not a user-editable list of active defaults.
  disabledNameRuleIds: z.array(z.string()).default([]).volatile().description(JSON.stringify({ version: 1, ...SECURITY_RULE_CATALOG })),
  disabledMaskRuleIds: z.array(z.string()).default([]).volatile(),
  extraNameRules: z.array(z.string()).default([]).volatile(),
  extraDirSegments: z.array(z.string()).default([]).volatile(),
  nameAllowPaths: z.array(z.string()).default([]).volatile(),
  customMaskPrefixes: z.array(z.object({ prefix: z.string(), minSuffix: z.number() })).default([]).volatile(),
})

export function apply(ctx, config) {
  let active = true
  ctx.effect(() => () => { active = false })
  const readField = (name, fallback) => {
    const field = config?.[name]
    const value = typeof field?.get === 'function' ? field.get() : field
    return value === undefined ? fallback : value
  }
  const configured = policy => active
    ? selectWritableRoots(readField('writableRoots', []), readField('workspaceRoots', []), policy?.workspaceRoot)
    : []
  const warn = message => ctx.logger.warn(message)
  ctx.provide('writableDirectoryScope', {
    roots: configured,
    windowsEnabled: () => active && readField('windowsShellExperimental', false) === true,
    warn,
  })
  ctx.inject(['tools'], scope => {
    const readSecurity = () => ({
      hiddenPaths: readField('hiddenPaths', []),
      protectSensitiveNames: readField('protectSensitiveNames', true),
      maskSecrets: readField('maskSecrets', true),
      disabledNameRuleIds: readField('disabledNameRuleIds', []),
      disabledMaskRuleIds: readField('disabledMaskRuleIds', []),
      extraNameRules: readField('extraNameRules', []),
      extraDirSegments: readField('extraDirSegments', []),
      nameAllowPaths: readField('nameAllowPaths', []),
      customMaskPrefixes: readField('customMaskPrefixes', []),
    })
    scope.tools.guard(createSecurityGuard(readSecurity))
    scope.on('tools/post-execute', createSecurityPostHandler(readSecurity), { prepend: true })
  })
  let interceptions = 0
  ctx.on('internal/get', (reader, service, _error, next) => {
    const original = next()
    interceptions++
    if (service === 'fs' && typeof original?.writeText === 'function' &&
        typeof original?.editText === 'function' && typeof original?.sandboxMode === 'string') {
      return wrapFilesystem(original, configured, () => reader.get('sandboxPolicy', false)?.resolve())
    }
    return original
  })
  // This internal Cordis hook is version-sensitive; report when it is absent.
  void ctx.sandboxPolicy
  if (!interceptions) warn('writable-directories: service interception is unavailable; no directories will be granted')
}
