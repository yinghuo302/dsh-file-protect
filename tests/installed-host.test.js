import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { wrapFilesystem, wrapSandbox } from '../sandbox.js'

const appDir = process.env.DSH_APP_DIR

test('current host fs: extra directories, edits, boundaries and read-only', { skip: !appDir }, async () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const workspace = join(fixture, 'workspace')
  const first = join(fixture, 'first')
  const second = join(fixture, 'second')
  const other = join(fixture, 'other')
  try {
    for (const dir of [workspace, first, second, other]) mkdirSync(dir)
    const modulePath = join(appDir, 'node_modules/@deepseek-ai/dsh-fs-sandbox/lib/index.js')
    const { SandboxedFileSystem } = await import(pathToFileURL(modulePath).href)
    const policy = { mode: 'workspace-write', workspaceRoot: workspace }
    const ctx = { reflect: { provide() {} }, sandboxPolicy: { defaultMode: 'workspace-write', resolve: () => policy } }
    const inner = new SandboxedFileSystem(ctx, { cwd: workspace, diffBasisMaxBytes: 1048576 })
    const fs = wrapFilesystem(inner, () => [first, second], () => policy)
    if (process.platform === 'linux') {
      const localSandboxModule = join(appDir, 'node_modules/@deepseek-ai/dsh-sandbox-local/lib/index.js')
      const { LocalSandboxProvider } = await import(pathToFileURL(localSandboxModule).href)
      const provider = Object.create(LocalSandboxProvider.prototype)
      provider.internals = { chain: ['landlock'] }
      const sandbox = wrapSandbox(provider, () => [first, second])
      const baseline = await provider.confine(['bash', '-c', 'true'], policy)
      const confined = await sandbox.confine(['bash', '-c', 'true'], policy)
      assert.equal(confined.argv.filter(part => part === '--rw').length, baseline.argv.filter(part => part === '--rw').length + 2)
      assert.ok(confined.argv.includes(first) && confined.argv.includes(second))
      const readOnly = await sandbox.confine(['bash', '-c', 'true'], { ...policy, mode: 'read-only' })
      assert.ok(!readOnly.argv.includes(first) && !readOnly.argv.includes(second))
      const bubblewrap = Object.create(LocalSandboxProvider.prototype)
      bubblewrap.internals = { chain: ['bwrap'] }
      const bwrapConfined = await wrapSandbox(bubblewrap, () => [first, second]).confine(['bash', '-c', 'true'], policy)
      const separator = bwrapConfined.argv.length - 4
      assert.deepEqual(bwrapConfined.argv.slice(separator - 6, separator), ['--bind', first, first, '--bind', second, second])
    }
    const file = await inner.resolve(join(first, 'note.txt'))
    await fs.writeText(file, 'before', undefined, undefined, policy)
    await fs.editText(file, { oldString: 'before', newString: 'after', replaceAll: false }, undefined, undefined, policy)
    assert.equal(readFileSync(join(first, 'note.txt'), 'utf8'), 'after')
    await fs.writeText(await inner.resolve(join(second, 'file.txt')), 'second', undefined, undefined, policy)
    assert.equal(readFileSync(join(second, 'file.txt'), 'utf8'), 'second')
    await assert.rejects(fs.writeText(await inner.resolve(join(other, 'file.txt')), 'no', undefined, undefined, policy), { code: 'FS_SANDBOX_DENIED' })
    await assert.rejects(fs.writeText(file, 'no', undefined, undefined, { ...policy, mode: 'read-only' }), { code: 'FS_SANDBOX_DENIED' })
  } finally {
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) {
      throw new Error('refusing to remove an unexpected test fixture')
    }
    rmSync(fixture, { recursive: true, force: true })
  }
})
