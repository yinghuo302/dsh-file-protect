import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { bashProbeArguments, bashProbeEnvironment } from './bash-probe.js'

test('Bash probe removes inherited startup scripts and preserves other variables', () => {
  assert.deepEqual(bashProbeEnvironment({ BASH_ENV: 'ignored', ENV: 'ignored', SHELLOPTS: 'ignored', BASHOPTS: 'ignored', CDPATH: 'ignored', 'BASH_FUNC_printf%%': 'ignored', PATH: '/bin' }), { PATH: '/bin', DSH_SUBPROCESS_CONTROL: '', LC_ALL: 'C' })
})

test('Bash probe marks successful and failed redirection after startup', { skip: process.platform === 'win32' || !existsSync('/bin/bash') }, () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const physicalFixture = realpathSync.native(fixture)
  assert.equal(dirname(physicalFixture), realpathSync.native(process.cwd()))
  try {
    const execute = (target, expectedCwd = realpathSync.native(fixture)) => {
      const args = bashProbeArguments('/bin/bash', target, expectedCwd, 'posix')
      const result = spawnSync(args[0], args.slice(1), { cwd: fixture, encoding: 'utf8', timeout: 5000, env: bashProbeEnvironment(process.env) })
      assert.ifError(result.error); assert.equal(result.signal, null)
      assert.match(result.stdout, /BASH_STARTED/)
      return result
    }
    const success = execute('created.txt')
    assert.equal(success.status, 0); assert.match(success.stdout, /BASH_CWD_VERIFIED/); assert.match(success.stdout, /BASH_WROTE/)
    assert.equal(readFileSync(join(fixture, 'created.txt'), 'utf8'), 'ok')
    // A missing parent exercises the failure marker; this is not an ACL denial test.
    const failure = execute('missing-parent/file.txt')
    assert.equal(failure.status, 42); assert.match(failure.stdout, /BASH_CWD_VERIFIED/); assert.match(failure.stdout, /BASH_DENIED/)
    assert.equal(existsSync(join(fixture, 'missing-parent/file.txt')), false)
    const wrongCwd = execute('must-not-exist.txt', join(fixture, 'different-directory'))
    assert.equal(wrongCwd.status, 43); assert.match(wrongCwd.stdout, /BASH_CWD_MISMATCH/)
    assert.equal(existsSync(join(fixture, 'must-not-exist.txt')), false)
  } finally {
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-') || realpathSync.native(fixture) !== physicalFixture) throw new Error('refusing to remove unexpected or redirected fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})
