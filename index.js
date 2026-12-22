import z from '@deepseek-ai/schemastery'
import { wrapFilesystem, wrapSandbox } from './sandbox.js'

export const name = 'writable-directories'
export const inject = ['sandboxPolicy']
export const Config = z.object({
  writableRoots: z.array(z.string()).default([]).volatile(),
})

export function apply(ctx, config) {
  let active = true
  ctx.effect(() => () => { active = false })
  const configured = () => {
    if (!active) return []
    const field = config?.writableRoots
    return typeof field?.get === 'function' ? field.get() : field
  }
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
      return wrapSandbox(original, configured, warn)
    }
    return original
  })
  // This internal Cordis hook is version-sensitive; report when it is absent.
  void ctx.sandboxPolicy
  if (!interceptions) warn('writable-directories: service interception is unavailable; no directories will be granted')
}
