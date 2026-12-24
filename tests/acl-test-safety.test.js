import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFixtureSafety, sameLocalPhysicalPath } from './acl-test-safety.js'

test('fixture identity preserves component casing and rejects network paths', () => {
  assert.equal(sameLocalPhysicalPath('C:\\Case\\dir', 'c:/Case/dir'), true)
  assert.equal(sameLocalPhysicalPath('C:\\Case\\dir', 'C:\\case\\dir'), false)
  assert.equal(sameLocalPhysicalPath('\\\\server\\share\\dir', '\\\\server\\share\\dir'), false)
  assert.equal(sameLocalPhysicalPath('relative', 'relative'), false)
})

test('ACL fixture guard preserves successful and denied child results', async () => {
  const calls = []
  const safety = createFixtureSafety('fixture', (exe, args, options) => {
    calls.push({ exe, args, options })
    return { status: 42, signal: null, error: undefined, stderr: 'Permission denied' }
  })
  const policy = { mode: 'read-only' }
  const confined = await safety.confine({ confine: async (argv, received) => { assert.equal(received, policy); return { argv } } }, ['runner', 'arg'], policy)
  const result = safety.execute(confined.argv, { encoding: 'utf8' })
  assert.equal(result.status, 42)
  assert.deepEqual(calls, [{ exe: 'runner', args: ['arg'], options: { encoding: 'utf8' } }])
  assert.equal(safety.safeToRemove, true)
})

test('ACL fixture guard retains failed or malformed confinement', async () => {
  for (const sandbox of [{ confine() { throw new Error('rollback failed') } }, { confine: async () => ({ argv: [] }) }]) {
    const safety = createFixtureSafety('fixture')
    await assert.rejects(safety.confine(sandbox, ['command'], {}), /fixture retained at fixture/)
    assert.equal(safety.safeToRemove, false)
    assert.ok(safety.retainedCause.cause instanceof Error)
  }
})

test('ACL fixture guard retains uncertain execution and cleanup failures', () => {
  const failures = [
    () => { throw new Error('spawn threw') },
    () => ({ error: new Error('timeout') }),
    () => ({ signal: 'SIGTERM' }),
    () => ({ status: null, signal: null }),
    () => ({ status: 0, signal: null, stderr: null }),
    () => ({ status: 0, signal: null, stderr: 'windows-acl-run: cleanup: failed' }),
    () => null,
  ]
  for (const spawn of failures) {
    const safety = createFixtureSafety('fixture', spawn)
    assert.throws(() => safety.execute(['runner'], {}), /fixture retained at fixture/)
    assert.equal(safety.safeToRemove, false)
    assert.ok(safety.retainedCause instanceof Error)
  }
})

test('ACL fixture guard retains simultaneous execution and cleanup diagnostics', () => {
  const timeout = new Error('timeout')
  const safety = createFixtureSafety('fixture', () => ({ error: timeout, signal: 'SIGTERM', status: null, stderr: 'windows-acl-run: cleanup: failed' }))
  assert.throws(() => safety.execute(['runner'], {}), /fixture retained at fixture/)
  assert.ok(safety.retainedCause.cause instanceof AggregateError)
  assert.ok(safety.retainedCause.cause.errors.includes(timeout))
  assert.ok(safety.retainedCause.cause.errors.some(error => /cleanup: failed/.test(error.message)))
  assert.ok(safety.retainedCause.cause.errors.some(error => /SIGTERM/.test(error.message)))
})

test('ACL fixture guard preserves the first retention cause', () => {
  const safety = createFixtureSafety('fixture')
  const first = safety.retain('first', new Error('original'))
  safety.retain('second', new Error('later'))
  assert.equal(safety.retainedCause, first)
})
