import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { apply, Config } from '../index.js'

const appDir = process.env.DSH_APP_DIR

test('real Cordis and DSH filesystem isolate workspaces and apply revocation', { skip: !appDir }, async t => {
  if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(process.cwd())) { t.skip('Windows workspace-scoped roots require a local drive path'); return }
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  let physicalFixture
  try {
    physicalFixture = realpathSync.native(fixture)
    assert.equal(dirname(physicalFixture), realpathSync.native(process.cwd()), 'fixture must belong to the working directory')
  } catch (error) { throw new Error(`Cannot verify owned fixture; retained at ${fixture}`, { cause: error }) }
  let root, operationError
  try {
    const names = ['work-a', 'work-b', 'extra-a', 'extra-b', 'shared', 'outside']
    const paths = Object.fromEntries(names.map(name => [name, join(physicalFixture, name)]))
    for (const path of Object.values(paths)) mkdirSync(path)
    const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
    const { Context, Service } = await import(moduleUrl('cordis'))
    const { SandboxedFileSystem } = await import(moduleUrl('dsh-fs-sandbox'))
    const policyA = { mode: 'workspace-write', workspaceRoot: paths['work-a'] }
    const policyB = { mode: 'workspace-write', workspaceRoot: paths['work-b'] }
    root = new Context()
    class Policy extends Service {
      constructor(ctx) { super(ctx, 'sandboxPolicy'); this.defaultMode = 'workspace-write' }
      resolve() { return policyA }
    }
    await root.plugin(Policy)
    await root.plugin(SandboxedFileSystem, { cwd: paths['work-a'], diffBasisMaxBytes: 1048576 })
    const inner = root.get('fs')
    const entries = [
      { workspace: paths['work-a'], roots: [paths['extra-a']] },
      { workspace: paths['work-b'], roots: [paths['extra-b']] },
    ]
    const feature = await root.plugin({ name: 'workspace-roots-test', apply, inject: ['sandboxPolicy'], Config }, { writableRoots: [paths.shared], workspaceRoots: entries })
    let getFs
    await root.plugin(Object.assign(ctx => { getFs = () => ctx.fs }, { inject: ['fs'] }))
    assert.notEqual(getFs(), inner, 'the live plugin must intercept the filesystem service')
    const baseline = async (directory, name, policy) => {
      const filename = join(directory, name)
      await assert.rejects(inner.writeText(await inner.resolve(filename), 'no', undefined, undefined, policy), { code: 'FS_SANDBOX_DENIED' }, 'fixture must be outside all default writable roots')
      assert.equal(existsSync(filename), false)
    }
    await baseline(paths['extra-a'], 'baseline-a-denied.txt', policyA)
    await baseline(paths['extra-b'], 'baseline-b-denied.txt', policyB)
    await baseline(paths.shared, 'baseline-shared-a-denied.txt', policyA)
    await baseline(paths.shared, 'baseline-shared-b-denied.txt', policyB)
    await baseline(paths.outside, 'baseline-outside-denied.txt', policyA)
    const write = async (directory, name, policy, allowed) => {
      const filename = join(directory, name)
      assert.equal(existsSync(filename), false, 'each probe must use a new target')
      const target = await inner.resolve(filename)
      if (allowed) {
        await getFs().writeText(target, 'ok', undefined, undefined, policy)
        assert.equal(readFileSync(filename, 'utf8'), 'ok')
      } else {
        await assert.rejects(getFs().writeText(target, 'no', undefined, undefined, policy), { code: 'FS_SANDBOX_DENIED' })
        assert.equal(existsSync(filename), false, 'a rejected write must not create a file')
      }
    }
    await write(paths['work-a'], 'a-base.txt', policyA, true)
    await write(paths['work-b'], 'b-base.txt', policyB, true)
    await write(paths['work-b'], 'a-other-work-denied.txt', policyA, false)
    await write(paths['work-a'], 'b-other-work-denied.txt', policyB, false)
    await write(paths['extra-a'], 'a-own.txt', policyA, true)
    await write(paths['extra-a'], 'fallback-a.txt', undefined, true)
    await write(paths['extra-b'], 'fallback-other-denied.txt', undefined, false)
    const existing = await inner.resolve(join(paths['extra-a'], 'a-own.txt'))
    await getFs().editText(existing, { oldString: 'ok', newString: 'edited', replaceAll: false }, undefined, undefined, policyA)
    await assert.rejects(getFs().editText(existing, { oldString: 'edited', newString: 'wrong', replaceAll: false }, undefined, undefined, policyB), { code: 'FS_SANDBOX_DENIED' })
    assert.equal(readFileSync(join(paths['extra-a'], 'a-own.txt'), 'utf8'), 'edited')
    await write(paths['extra-b'], 'a-other-denied.txt', policyA, false)
    await write(paths.shared, 'a-shared.txt', policyA, true)
    await write(paths['extra-b'], 'b-own.txt', policyB, true)
    await write(paths['extra-a'], 'b-other-denied.txt', policyB, false)
    await write(paths.shared, 'b-shared.txt', policyB, true)
    await write(paths.outside, 'outside-denied.txt', policyA, false)
    await write(paths['extra-a'], 'readonly-denied.txt', { ...policyA, mode: 'read-only' }, false)
    feature.update({ writableRoots: [paths.shared], workspaceRoots: [...entries, { workspace: paths['work-a'], roots: [paths['extra-b']] }] })
    await feature.await()
    await write(paths['extra-a'], 'ambiguous-a-denied.txt', policyA, false)
    await write(paths['extra-b'], 'ambiguous-b-denied.txt', policyA, false)
    await write(paths.shared, 'ambiguous-global-still-allowed.txt', policyA, true)
    await write(paths['extra-b'], 'b-still-allowed-during-conflict.txt', policyB, true)
    feature.update({ writableRoots: [paths.shared], workspaceRoots: entries.filter(row => row.workspace !== paths['work-a']) })
    await feature.await()
    await assert.rejects(getFs().editText(existing, { oldString: 'edited', newString: 'revoked', replaceAll: false }, undefined, undefined, policyA), { code: 'FS_SANDBOX_DENIED' })
    assert.equal(readFileSync(join(paths['extra-a'], 'a-own.txt'), 'utf8'), 'edited')
    await write(paths['extra-a'], 'revoked-denied.txt', policyA, false)
    await write(paths['extra-a'], 'fallback-revoked-denied.txt', undefined, false)
    await write(paths.shared, 'a-shared-after-revocation.txt', policyA, true)
    await write(paths['extra-b'], 'b-after-revocation.txt', policyB, true)
  } catch (error) {
    operationError = error
    throw error
  } finally {
    try {
      await root?.fiber.dispose()
      if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-') || realpathSync.native(fixture) !== physicalFixture) throw new Error('refusing to remove unexpected or redirected fixture')
      rmSync(fixture, { recursive: true, force: true })
    } catch (error) {
      const cause = operationError ? new AggregateError([operationError, error], 'test and cleanup failed') : error
      throw new Error(`Fixture cleanup failed; fixture may remain at ${fixture}`, { cause })
    }
  }
})
