import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { apply, Config } from '../index.js'
import WritableDirectoriesSandbox, { validateOriginalSandbox, validateReplacementConfig } from '../sandbox-provider.js'

const appDir = process.env.DSH_APP_DIR
const original = () => ({ options: { id: 'sandbox', name: '@deepseek-ai/dsh-sandbox-local' }, disabled: true })

test('bundle patch disables the real base sandbox row before inserting replacement', { skip: !appDir }, async () => {
  const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
  const { composeEntries, loadOverlayPatches } = await import(moduleUrl('dsh-app-boot'))
  const base = loadOverlayPatches('test', join(appDir, 'node_modules/@deepseek-ai/dsh-base/cordis.patch.yml'))
  const patch = loadOverlayPatches('test', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
  const warnings = [], rows = composeEntries([base, patch], message => warnings.push(message))
  const flatten = entries => entries.flatMap(row => [row, ...(row.group && Array.isArray(row.config) ? flatten(row.config) : [])])
  const all = flatten(rows), old = all.filter(row => row.id === 'sandbox'), next = all.filter(row => row.id === 'writable-directories-sandbox')
  assert.deepEqual(warnings, [])
  assert.equal(old.length, 1); assert.equal(old[0].name, '@deepseek-ai/dsh-sandbox-local'); assert.equal(old[0].disabled, true)
  assert.equal(next.length, 1); assert.equal(next[0].name, 'dsh-writable-directories-local/sandbox-provider')
})

test('real Loader exposes the disabled original entry to configEditor', { skip: !appDir || process.platform !== 'linux' }, async () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const configPath = join(fixture, 'cordis.json')
  writeFileSync(join(fixture, 'package.json'), '{}')
  const provider = fileURLToPath(new URL('../sandbox-provider.js', import.meta.url))
  const settingsPlugin = fileURLToPath(new URL('../index.js', import.meta.url))
  writeFileSync(configPath, JSON.stringify([{ id: 'sandbox', name: '@deepseek-ai/dsh-sandbox-local', disabled: true }, { id: 'writable-directories-sandbox', name: provider }, { id: 'writable-directories', name: settingsPlugin }]))
  const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
  const { Context, Service } = await import(moduleUrl('cordis'))
  const { Loader } = await import(moduleUrl('cordis-plugin-loader'))
  const { ConfigEditor } = await import(moduleUrl('dsh-config-editor'))
  const { SettingsForms } = await import(moduleUrl('dsh-settings'))
  const { mountRootInclude } = await import(moduleUrl('dsh-app-boot'))
  const root = new Context()
  class Policy extends Service { constructor(ctx) { super(ctx, 'sandboxPolicy') } }
  class Profile extends Service { constructor(ctx) { super(ctx, 'profileContext'); this.dir = fixture; this.home = fixture; this.name = 'test' } }
  try {
    await root.plugin(Loader)
    await root.plugin(Policy)
    await mountRootInclude(root, configPath)
    await root.plugin(Profile)
    const editor = await root.plugin(ConfigEditor)
    await root.plugin(SettingsForms)
    await root.loader.await()
    const descriptor = root.get('settings').describe({ redactSecrets: true }).find(row => row.ns === 'writable-directories')
    assert.ok(descriptor, 'real settings service exposes the plugin form')
    const schema = descriptor.schema, formRoot = schema.refs[schema.uid]
    assert.equal(schema.refs[formRoot.dict.hiddenPaths].meta.description, 'Host path style: posix')
    const rules = JSON.parse(schema.refs[formRoot.dict.disabledNameRuleIds].meta.description)
    assert.ok(rules.names.some(rule => rule.id === 'npmrc' && rule.match === '.npmrc'))
    assert.ok(rules.masks.some(rule => rule.id === 'structured-sensitive-field'))
    const entries = root.get('configEditor').entries()
    const originalEntry = entries.find(row => row.options.id === 'sandbox')
    const replacementEntry = entries.find(row => row.options.id === 'writable-directories-sandbox')
    assert.ok(originalEntry); assert.equal(originalEntry.disabled, true)
    assert.ok(replacementEntry)
    assert.doesNotThrow(() => validateOriginalSandbox(root.get('configEditor')))
    const sandbox = root.get('sandbox')
    assert.ok(sandbox, 'replacement activates under the real Loader')
    originalEntry.options.disabled = false
    assert.throws(() => sandbox.confine(['bash'], { mode: 'read-only' }), /original sandbox entry/)
    originalEntry.options.disabled = true
    originalEntry.options.config = { runnerCommand: ['custom'] }
    assert.throws(() => sandbox.confine(['bash'], { mode: 'read-only' }), /custom configuration/)
    delete originalEntry.options.config
    await replacementEntry.update({ disabled: true })
    await root.loader.await()
    assert.equal(root.get('sandbox'), undefined, 'disabling the replacement fails closed')
    await replacementEntry.update({ disabled: false })
    await root.loader.await()
    assert.ok(root.get('sandbox'), 'reenabling restores the replacement')
    await editor.dispose()
    await root.loader.await()
    assert.equal(root.get('sandbox'), undefined, 'losing configEditor fails closed')
    await root.plugin(ConfigEditor)
    await root.loader.await()
    assert.ok(root.get('sandbox'), 'restoring configEditor restores the replacement')
  } finally {
    await root.fiber.dispose()
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) throw new Error('refusing to remove an unexpected test fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('sandbox replacement rejects unknown, active and customized original providers', () => {
  const editor = rows => ({ entries: () => rows })
  assert.doesNotThrow(() => validateOriginalSandbox(editor([original()])))
  assert.doesNotThrow(() => validateOriginalSandbox(editor([{ ...original(), options: { ...original().options, config: { runnerCommand: [], runnerFailureSignatures: [], probeTimeoutMs: 5000 } } }])))
  assert.doesNotThrow(() => validateReplacementConfig({ runnerCommand: [], runnerFailureSignatures: [], probeTimeoutMs: 5000 }))
  assert.throws(() => validateReplacementConfig({ runnerCommand: ['custom'], runnerFailureSignatures: ['error'], probeTimeoutMs: 5000 }), /default runner/)
  assert.throws(() => validateReplacementConfig({ runnerCommand: [], runnerFailureSignatures: [], probeTimeoutMs: 1 }), /default runner/)
  for (const rows of [[], [original(), original()], [{ ...original(), disabled: false }], [{ ...original(), options: { id: 'sandbox', name: 'third-party' } }], [{ ...original(), options: { ...original().options, config: { runnerCommand: ['custom'] } } }], [{ ...original(), options: { ...original().options, config: { probeTimeoutMs: { __jsExpr: '5000' } } } }], [{ ...original(), options: { ...original().options, config: { unknown: true } } }]]) {
    assert.throws(() => validateOriginalSandbox(editor(rows)), /writable-directories/)
  }
})

test('replacement sandbox serves both access paths and survives settings unload', { skip: !appDir || process.platform !== 'linux' }, async () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const workspace = join(fixture, 'workspace'), extra = join(fixture, 'extra')
  mkdirSync(workspace); mkdirSync(extra)
  const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
  const { Context, Service } = await import(moduleUrl('cordis'))
  const root = new Context(), policy = { mode: 'workspace-write', workspaceRoot: workspace }
  const baseEntry = original()
  class Policy extends Service {
    constructor(ctx) { super(ctx, 'sandboxPolicy'); this.defaultMode = 'workspace-write' }
    resolve() { return policy }
  }
  class Editor extends Service {
    constructor(ctx) { super(ctx, 'configEditor') }
    entries() { return [baseEntry] }
  }
  class TestSandbox extends WritableDirectoriesSandbox {
    constructor(ctx, config) { super(ctx, config); this.internals = { chain: ['landlock'] } }
  }
  try {
    await root.plugin(Policy); await root.plugin(Editor)
    await root.plugin(TestSandbox)
    const sandbox = root.get('sandbox'), command = ['bash', '-c', 'true']
    assert.ok(sandbox)
    assert.ok(!(await sandbox.confine(command, policy)).argv.includes(extra), 'provider remains functional without settings')
    const settings = await root.plugin({ apply, inject: ['sandboxPolicy'], Config }, { workspaceRoots: [{ workspace, roots: [extra] }] })
    let invoke, invokeGet
    await root.plugin(Object.assign(ctx => {
      invoke = (argv, current) => ctx.sandbox.confine(argv, current)
      invokeGet = (argv, current) => ctx.get('sandbox').confine(argv, current)
    }, { inject: ['sandbox'] }))
    assert.equal((await invoke(command, policy)).argv.filter(part => part === extra).length, 1)
    assert.ok((await invokeGet(command, policy)).argv.includes(extra))
    assert.ok((await sandbox.confine(command, policy)).argv.includes(extra))
    assert.ok(!(await invoke(command, { ...policy, workspaceRoot: join(fixture, 'other') })).argv.includes(extra))
    assert.ok(!(await invoke(command, { ...policy, mode: 'read-only' })).argv.includes(extra))
    baseEntry.options.config = { runnerCommand: ['custom'] }
    assert.throws(() => sandbox.confine(command, policy), /custom configuration/)
    delete baseEntry.options.config
    await settings.dispose()
    assert.ok(root.get('sandbox'), 'sandbox remains registered when settings stop')
    assert.ok(!(await sandbox.confine(command, policy)).argv.includes(extra))
  } finally {
    await root.fiber.dispose()
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) throw new Error('refusing to remove an unexpected test fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('Cordis runtime intercepts sandboxed fs service reads', { skip: !appDir }, async () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const workspace = join(fixture, 'workspace')
  const extra = join(fixture, 'extra')
  mkdirSync(workspace)
  mkdirSync(extra)
  const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
  const { Context, Service } = await import(moduleUrl('cordis'))
  const { SandboxedFileSystem } = await import(moduleUrl('dsh-fs-sandbox'))
  const root = new Context()
  const policy = { mode: 'workspace-write', workspaceRoot: workspace }
  class Policy extends Service {
    constructor(ctx) { super(ctx, 'sandboxPolicy'); this.defaultMode = 'workspace-write' }
    resolve() { return policy }
  }
  try {
    await root.plugin(Policy)
    await root.plugin(SandboxedFileSystem, { cwd: workspace, diffBasisMaxBytes: 1048576 })
    const plugin = await root.plugin(Object.assign(apply, { inject: ['sandboxPolicy'], Config }), { workspaceRoots: [{ workspace, roots: [extra] }] })
    let fs
    await root.plugin(Object.assign(ctx => { fs = ctx.fs }, { inject: ['fs'] }))
    assert.ok(fs)
    const target = await fs.resolve(join(extra, 'a.txt'))
    await fs.writeText(target, 'works', undefined, undefined, policy)
    assert.equal(readFileSync(join(extra, 'a.txt'), 'utf8'), 'works')
    const unrelated = { ...policy, workspaceRoot: join(fixture, 'other-workspace') }
    const denied = await fs.resolve(join(extra, 'denied.txt'))
    await assert.rejects(fs.writeText(denied, 'no', undefined, undefined, unrelated), { code: 'FS_SANDBOX_DENIED' })
    await assert.rejects(fs.writeText(denied, 'no', undefined, undefined, { ...policy, mode: 'read-only' }), { code: 'FS_SANDBOX_DENIED' })
    await plugin.dispose()
    const afterUnload = await fs.resolve(join(extra, 'after-unload.txt'))
    await assert.rejects(fs.writeText(afterUnload, 'no', undefined, undefined, policy), { code: 'FS_SANDBOX_DENIED' })
  } finally {
    await root.fiber.dispose()
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) throw new Error('refusing to remove an unexpected test fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})
