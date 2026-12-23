import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { grantWindowsDirectories, parseWindowsProfile, workspaceScopeSid } from '../windows-profile.js'
import { runProfile } from '../windows-runner.js'
import { selectWritableRoots } from '../sandbox.js'

const profile = ['--workspace', 'C:\\work', '--temp', 'C:\\temp\\session', '--mode', 'workspace-write', '--write-sid', 'sid', '--temp-write-sid', 'temp-sid']
const command = ['powershell.exe', '-Command', 'hello']
const runner = 'C:\\dsh\\node_modules\\@deepseek-ai\\dsh-sandbox-windows-acl\\lib\\runner.js'
const policy = { workspaceRoot: 'C:\\work' }

test('dedicated runner entry executes through a symlink', { skip: process.platform === 'win32' }, () => {
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  try {
    const link = join(fixture, 'entry.js')
    symlinkSync(fileURLToPath(new URL('../windows-entry.js', import.meta.url)), link)
    const result = spawnSync(process.execPath, [link], { encoding: 'utf8', timeout: 5000 })
    assert.equal(result.status, 127)
    assert.match(result.stderr, /windows-acl-run: Windows ACL runner requires Windows/)
  } finally {
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) throw new Error('refusing to remove unexpected fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('parse rc.2 profiles strictly with or without seam SIDs', () => {
  assert.equal(parseWindowsProfile(profile).workspace, 'C:\\work')
  assert.equal(parseWindowsProfile(profile.slice(0, 6)).writeSid, undefined)
  for (const args of [[...profile, '--mode', 'workspace-write'], [...profile, '--other', 'x'], profile.slice(0, -2), [...profile.slice(0, 4), '--mode', 'read-only'], [...profile.slice(0, 4), '--mode', 'danger-full-access'], [...profile, '--temp']]) assert.throws(() => parseWindowsProfile(args))
  assert.throws(() => parseWindowsProfile([...profile, '--additional-root', 'D:\\x']))
  assert.throws(() => parseWindowsProfile([...profile, '--additional-root', 'D:\\x'], true))
})

test('rewrite only the scoped rc.2 Node runner and preserve original command', () => {
  const selected = selectWritableRoots(['C:\\global'], [{ workspace: 'C:\\work', roots: ['D:\\shared'] }, { workspace: 'C:\\other', roots: ['D:\\forbidden'] }], 'c:\\WORK', 'win32')
  for (const flags of [profile, profile.slice(0, 6)]) {
    const confined = { argv: [process.execPath, runner, ...flags, '--', ...command], extra: 7 }
    const result = grantWindowsDirectories(confined, command, selected, policy, 'win32')
    assert.ok(result)
    const parsed = parseWindowsProfile(result.argv.slice(2, result.argv.length - command.length - 1), true)
    assert.deepEqual(parsed.roots, ['C:\\global', 'D:\\shared'])
    assert.equal(parsed.upstreamRunner, runner)
    assert.deepEqual(result.argv.slice(-command.length), command)
    assert.equal(result.extra, 7)
    assert.deepEqual(confined.argv, [process.execPath, runner, ...flags, '--', ...command])
  }
})

test('reject non-sandbox, mismatched or malformed runner profiles', () => {
  const argv = [process.execPath, runner, ...profile, '--', ...command]
  const grant = (a, roots = ['D:\\shared'], p = policy, original = command, platform = 'win32') => grantWindowsDirectories({ argv: a }, original, roots, p, platform)
  for (const bad of [
    ['node', ...argv.slice(1)],
    [process.execPath, 'C:\\bad\\runner.js', ...argv.slice(2)],
    [process.execPath, runner + '.other', ...argv.slice(2)],
    [process.execPath, runner, ...profile, '--other', 'x', '--', ...command],
    [process.execPath, runner, ...profile, '--mode', 'workspace-write', '--', ...command],
    [process.execPath, runner, ...profile.slice(0, 4), '--mode', 'read-only', '--', ...command],
    [process.execPath, runner, ...profile.slice(0, 4), '--mode', 'danger-full-access', '--', ...command],
    [process.execPath, runner, ...profile, ...command],
  ]) assert.equal(grant(bad), undefined)
  assert.equal(grant(argv, ['D:\\shared'], { workspaceRoot: 'C:\\other' }), undefined)
  assert.equal(grant(argv, ['\\\\server\\share\\data']), undefined)
  assert.equal(grant(argv, ['D:\\shared'], policy, ['different']), undefined)
  assert.equal(grant(argv, ['D:\\shared'], policy, command, 'linux'), undefined)
  assert.equal(grant(command), undefined)
})

test('upstream root-set capability is deterministic, case/order independent and scope sensitive', () => {
  const sid = workspaceScopeSid(['C:\\work', 'D:\\extra'])
  assert.match(sid, /^S-1-4-(\d+-){4}2$/)
  assert.equal(sid, workspaceScopeSid(['d:\\EXTRA', 'c:\\WORK', 'C:\\work']))
  assert.notEqual(sid, workspaceScopeSid(['C:\\work']))
  assert.notEqual(sid, workspaceScopeSid(['C:\\work', 'D:\\other']))
})

function fixture(fail = '') {
  const events = [], options = [], errors = []
  const check = name => { events.push(name); if (fail === name) throw new Error(name) }
  const api = {
    workspaceWriteSid: p => `workspace:${p}`,
    tempWriteSid: p => `temp:${p}`,
    assertTempRootOutsideWorkspace: root => check(`boundary:${root}`),
    AclSandbox: class {
      constructor(opts) { options.push(opts); check('construct') }
      async init() { check('init') }
      spawn(spec) { assert.equal(spec.command, 'cmd'); check('spawn'); return { async wait() { check('wait'); return { exitCode: 42 } } } }
      dispose() { check('dispose:sandbox') }
    },
  }
  const ops = { verify: () => check('verify'), makeTemp: () => { check('makeTemp'); return 'private' }, removeTemp: () => check('removeTemp'), setTemp: () => check('setTemp'), reportCleanup: e => errors.push(e.message), control: false }
  return { api, ops, events, options, errors }
}
const base = { workspace: 'work', temp: 'session', roots: ['extra'] }

test('seam and standalone both use stable root-set SID and own private temp', async () => {
  for (const p of [base, { ...base, writeSid: 'workspace:work', tempWriteSid: 'temp:session' }]) {
    const f = fixture()
    assert.equal(await runProfile(p, ['cmd'], f.api, f.ops), 42)
    assert.deepEqual(f.options[0], { writableDirs: ['work', 'extra'], tempDir: 'private', writeSid: workspaceScopeSid(['work', 'extra']), tempWriteSid: 'temp:private', mode: 'workspace-write' })
    assert.deepEqual(f.events.slice(-2), ['dispose:sandbox', 'removeTemp'])
    assert.equal(f.events.filter(e => e === 'verify').length, 2)
  }
})

test('failures never spawn unrestricted and clean up owned temp', async () => {
  for (const phase of ['construct', 'init', 'spawn', 'wait']) {
    const f = fixture(phase)
    await assert.rejects(runProfile(base, ['cmd'], f.api, f.ops), new RegExp(phase))
    assert.ok(f.events.includes('removeTemp'), phase)
    assert.equal(f.events.includes('dispose:sandbox'), ['spawn', 'wait'].includes(phase))
  }
})

test('control close failure waits for the child before cleanup', async () => {
  const f = fixture()
  f.ops.control = true
  f.ops.closeControl = () => { f.events.push('closeControl'); throw new Error('close failed') }
  await assert.rejects(runProfile(base, ['cmd'], f.api, f.ops), /close failed/)
  assert.ok(f.events.indexOf('wait') > f.events.indexOf('closeControl'))
  assert.ok(f.events.indexOf('dispose:sandbox') > f.events.indexOf('wait'))
})

test('cleanup diagnostics do not mask child exit or skip later cleanup', async () => {
  const f = fixture('dispose:sandbox')
  assert.equal(await runProfile(base, ['cmd'], f.api, f.ops), 42)
  assert.deepEqual(f.errors, ['dispose:sandbox'])
  assert.ok(f.events.includes('removeTemp'))
})

test('mismatched seam SIDs fail before temp or sandbox creation', async () => {
  const f = fixture()
  await assert.rejects(runProfile({ ...base, writeSid: 'wrong', tempWriteSid: 'temp:session' }, ['cmd'], f.api, f.ops), /do not match/)
  assert.deepEqual(f.events, ['verify'])
})
