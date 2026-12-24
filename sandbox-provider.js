// Provider replacement follows dsh-plugin-multi-root-workspace (MIT).
import { LocalSandboxProvider } from '@deepseek-ai/dsh-sandbox-local'
import { wrapSandbox } from './sandbox.js'

/** Refuse an unexpected provider or legacy custom runner instead of changing its policy. */
export function validateOriginalSandbox(editor) {
  const rows = editor.entries().filter(entry => entry.options?.id === 'sandbox')
  if (rows.length !== 1 || rows[0].options.name !== '@deepseek-ai/dsh-sandbox-local' || rows[0].disabled !== true) {
    throw new Error('writable-directories: original sandbox entry is missing, active, ambiguous, or not the supported local provider')
  }
  const config = rows[0].options.config
  const isDefaultField = (key, value) => {
    if (key === 'runnerCommand' || key === 'runnerFailureSignatures') return Array.isArray(value) && value.length === 0
    if (key === 'probeTimeoutMs') return value === 5000
    return false
  }
  if (config != null && (typeof config !== 'object' || Array.isArray(config) || !Object.entries(config).every(([key, value]) => isDefaultField(key, value)))) {
    throw new Error('writable-directories: original sandbox has custom configuration; disable this bundle to restore the original provider')
  }
}

export function validateReplacementConfig(config) {
  if (!config || !Array.isArray(config.runnerCommand) || config.runnerCommand.length ||
      !Array.isArray(config.runnerFailureSignatures) || config.runnerFailureSignatures.length || config.probeTimeoutMs !== 5000) {
    throw new Error('writable-directories: replacement sandbox requires default runner configuration')
  }
}

/** One provider supplies both ctx.sandbox and ctx.get('sandbox'). */
export default class WritableDirectoriesSandbox extends LocalSandboxProvider {
  static inject = ['sandboxPolicy', 'configEditor']

  constructor(ctx, config) {
    const editor = ctx.configEditor
    validateOriginalSandbox(editor)
    validateReplacementConfig(config)
    super(ctx, config)
    this.originalSandboxEditor = editor
    this.readDirectoryScope = () => ctx.get('writableDirectoryScope')
    this.reportDirectoryWarning = message => ctx.logger.warn(message)
  }

  confine(argv, policy, signal) {
    validateOriginalSandbox(this.originalSandboxEditor)
    const inner = { confine: (args, current, abort) => super.confine(args, current, abort) }
    const roots = current => this.readDirectoryScope()?.roots(current) ?? []
    const windowsEnabled = () => this.readDirectoryScope()?.windowsEnabled() === true
    return wrapSandbox(inner, roots, this.reportDirectoryWarning, windowsEnabled).confine(argv, policy, signal)
  }
}
