import z from '@deepseek-ai/schemastery'
import { selectWritableRoots, wrapFilesystem, wrapSandbox } from './sandbox.js'
import { createSecurityGuard, createSecurityPostHandler } from './security.js'

export const name = 'writable-directories'
export const inject = ['sandboxPolicy']
export const Config = z.object({
  writableRoots: z.array(z.string()).default([]).volatile(),
  workspaceRoots: z.array(z.object({ workspace: z.string(), roots: z.array(z.string()) })).default([]).volatile(),
  windowsShellExperimental: z.boolean().default(false).volatile(),
  hiddenPaths: z.array(z.string()).default([]).volatile(),
  protectSensitiveNames: z.boolean().default(true).volatile(),
  maskSecrets: z.boolean().default(true).volatile(),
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
  ctx.inject(['tools'], scope => {
    const readSecurity = () => ({
      hiddenPaths: readField('hiddenPaths', []),
      protectSensitiveNames: readField('protectSensitiveNames', true),
      maskSecrets: readField('maskSecrets', true),
    })
    scope.tools.guard(createSecurityGuard(readSecurity))
    scope.on('tools/post-execute', createSecurityPostHandler(readSecurity), { prepend: true })
  })
  const warn = message => ctx.logger.warn(message)
  let interceptions = 0
  ctx.on('internal/get', (reader, service, _error, next) => {
    const original = next()
    interceptions++
    if (service === 'fs' && typeof original?.writeText === 'function' &&
        typeof original?.editText === 'function' && typeof original?.sandboxMode === 'string') {
      return wrapFilesystem(original, configured, () => reader.get('sandboxPolicy', false)?.resolve())
    }
    if (service === 'sandbox' && typeof original?.confine === 'function') {
      return wrapSandbox(original, configured, warn, () => active && readField('windowsShellExperimental', false) === true)
    }
    return original
  })
  // This internal Cordis hook is version-sensitive; report when it is absent.
  void ctx.sandboxPolicy
  if (!interceptions) warn('writable-directories: service interception is unavailable; no directories will be granted')
}
