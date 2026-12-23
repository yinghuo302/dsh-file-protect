import { test } from 'node:test'
import assert from 'node:assert/strict'
import { grantWindowsDirectories, parseWindowsProfile } from '../windows-profile.js'
import { randomWriteSid, runProfile } from '../windows-runner.js'
import { selectWritableRoots } from '../sandbox.js'

const profile = ['--workspace', 'C:\\work', '--temp', 'C:\\temp\\session', '--mode', 'workspace-write', '--write-sid', 'sid', '--temp-write-sid', 'temp-sid']
const command = ['powershell.exe', '-Command', 'hello']
const runner = 'C:\\dsh\\node_modules\\@deepseek-ai\\dsh-sandbox-windows-acl\\lib\\runner.js'

test('parse exact rc.2 profile; reject duplicate, unknown and half SID', () => {
  assert.equal(parseWindowsProfile(profile).workspace, 'C:\\work')
  assert.equal(parseWindowsProfile(profile.slice(0, 6)).writeSid, undefined)
  for (const args of [[...profile, '--mode', 'workspace-write'], [...profile, '--other', 'x'], profile.slice(0, -2), [...profile.slice(0, 4), '--mode', 'read-only']]) assert.throws(() => parseWindowsProfile(args))
})

test('grant only roots selected for this exact workspace and only matching runner profile', () => {
  const selected = selectWritableRoots(['C:\\global'], [{ workspace: 'C:\\work', roots: ['D:\\shared'] }, { workspace: 'C:\\other', roots: ['D:\\forbidden'] }], 'c:\\WORK', 'win32')
  const confined = { argv: [process.execPath, runner, ...profile, '--', ...command], extra: 7 }
  const result = grantWindowsDirectories(confined, command, selected, { workspaceRoot: 'C:\\work' }, 'win32')
  assert.ok(result)
  const parsed = parseWindowsProfile(result.argv.slice(2, result.argv.indexOf('--')), true)
  assert.deepEqual(parsed.roots, ['C:\\global', 'D:\\shared'])
  assert.deepEqual(result.argv.slice(-command.length), command)
  assert.equal(result.extra, 7)
  assert.equal(grantWindowsDirectories(confined, command, selected, { workspaceRoot: 'C:\\other' }, 'win32'), undefined)
  assert.equal(grantWindowsDirectories({ argv: [process.execPath, 'C:\\bad\\runner.js', ...profile, '--', ...command] }, command, selected, { workspaceRoot: 'C:\\work' }, 'win32'), undefined)
  assert.equal(grantWindowsDirectories(confined, command, ['\\\\server\\share\\data'], { workspaceRoot: 'C:\\work' }, 'win32'), undefined)
  const readOnly = { argv: [process.execPath, runner, '--workspace', 'C:\\work', '--temp', 'C:\\temp', '--mode', 'read-only', '--', ...command] }
  assert.equal(grantWindowsDirectories(readOnly, command, selected, { workspaceRoot: 'C:\\work' }, 'win32'), undefined)
})

test('each workspace capability is independently random', () => {
  const sids = Array.from({ length: 100 }, randomWriteSid)
  assert.equal(new Set(sids).size, sids.length)
  assert.match(sids[0], /^S-1-4-(\d+-){4}2$/)
})

function fixture(fail = '') {
  const events = [], options = []
  const check = name => { events.push(name); if (fail === name) throw new Error(name) }
  const api = {
    workspaceWriteSid: p => `workspace:${p}`,
    tempWriteSid: p => `temp:${p}`,
    assertTempRootOutsideWorkspace: () => check('boundary'),
    AclWriteGrant: { create(sid) {
      const kind = sid.startsWith('temp:') ? 'temp' : 'root'
      check(`create:${kind}`)
      return { add(path, standing) { assert.equal(standing, false); check(`add:${kind}:${path}`) }, dispose() { check(`dispose:${kind}`) } }
    } },
    AclSandbox: class {
      constructor(opts) { options.push(opts); check('construct') }
      async init() { check('init') }
      spawn() { check('spawn'); return { async wait() { check('wait'); return { exitCode: 42 } } } }
      dispose() { check('dispose:sandbox') }
    },
  }
  const ops = { verify: () => check('verify'), makeTemp: () => { check('makeTemp'); return 'private' }, removeTemp: () => check('removeTemp'), setTemp: () => check('setTemp'), control: false }
  return { api, ops, events, options }
}

const base = { workspace: 'work', temp: 'session', roots: ['extra'] }

test('seam temp SID is preserved; only roots receive ephemeral revocable grant', async () => {
  const f = fixture(), p = { ...base, writeSid: 'workspace:work', tempWriteSid: 'temp:session' }
  assert.equal(await runProfile(p, ['cmd'], f.api, f.ops), 42)
  assert.equal(f.options[0].tempDir, 'session')
  assert.equal(f.options[0].tempWriteSid, p.tempWriteSid)
  assert.equal(f.options[0].manageDacls, false)
  assert.notEqual(f.options[0].writeSid, p.writeSid)
  assert.ok(!f.events.includes('makeTemp') && !f.events.includes('dispose:temp'))
  assert.ok(f.events.includes('dispose:root'))
})

test('standalone temp is independently created, granted and removed', async () => {
  const f = fixture()
  await runProfile(base, ['cmd'], f.api, f.ops)
  assert.equal(f.options[0].tempDir, 'private')
  assert.equal(f.options[0].tempWriteSid, 'temp:private')
  assert.deepEqual(f.events.slice(-4), ['dispose:sandbox', 'dispose:temp', 'dispose:root', 'removeTemp'])
})

test('partial failures revoke all acquired grants and remove owned temp', async () => {
  for (const phase of ['add:root:work', 'add:root:extra', 'create:temp', 'add:temp:private', 'construct', 'init', 'spawn', 'wait']) {
    const f = fixture(phase)
    await assert.rejects(runProfile(base, ['cmd'], f.api, f.ops), new RegExp(phase))
    assert.ok(f.events.includes('dispose:root'), phase)
    assert.ok(f.events.includes('removeTemp'), phase)
    if (['add:temp:private', 'construct', 'init', 'spawn', 'wait'].includes(phase)) assert.ok(f.events.includes('dispose:temp'), phase)
  }
})

test('cleanup failure rejects and does not skip later cleanup', async () => {
  const f = fixture('dispose:temp')
  await assert.rejects(runProfile(base, ['cmd'], f.api, f.ops), error => error instanceof AggregateError && error.errors.some(e => e.message === 'dispose:temp'))
  assert.deepEqual(f.events.slice(-3), ['dispose:temp', 'dispose:root', 'removeTemp'])
})

test('mismatched seam SIDs fail before any grants', async () => {
  const f = fixture()
  await assert.rejects(runProfile({ ...base, writeSid: 'wrong', tempWriteSid: 'temp:session' }, ['cmd'], f.api, f.ops), /do not match/)
  assert.deepEqual(f.events, [])
})
