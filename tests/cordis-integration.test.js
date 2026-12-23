import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { apply, Config } from '../index.js'

const appDir = process.env.DSH_APP_DIR

test('Cordis sandbox consumer receives the workspace-specific shell grants', { skip: !appDir || process.platform !== 'linux' }, async () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const workspace = join(fixture, 'workspace'), extra = join(fixture, 'extra')
  mkdirSync(workspace); mkdirSync(extra)
  const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
  const { Context, Service } = await import(moduleUrl('cordis'))
  const root = new Context()
  const policy = { mode: 'workspace-write', workspaceRoot: workspace }
  class Policy extends Service {
    constructor(ctx) { super(ctx, 'sandboxPolicy') }
    resolve() { return policy }
  }
  class Sandbox extends Service {
    constructor(ctx) { super(ctx, 'sandbox') }
    async confine(argv) { return { argv: ['landlock-run', '--ro', '/', '--rw', workspace, '--', ...argv] } }
  }
  try {
    await root.plugin(Policy); await root.plugin(Sandbox)
    await root.plugin(Object.assign(apply, { inject: ['sandboxPolicy'], Config }), { workspaceRoots: [{ workspace, roots: [extra] }] })
    let invoke
    await root.plugin(Object.assign(ctx => { invoke = (argv, current) => ctx.sandbox.confine(argv, current) }, { inject: ['sandbox'] }))
    const command = ['shell', '-c', 'write']
    assert.ok((await invoke(command, policy)).argv.includes(extra))
    assert.ok(!(await invoke(command, { ...policy, workspaceRoot: join(fixture, 'other') })).argv.includes(extra))
    assert.ok(!(await invoke(command, { ...policy, mode: 'read-only' })).argv.includes(extra))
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
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) {
      throw new Error('refusing to remove an unexpected test fixture')
    }
    rmSync(fixture, { recursive: true, force: true })
  }
})
