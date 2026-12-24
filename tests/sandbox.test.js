import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { containsDirectory, grantLinuxDirectories, grantSeatbeltDirectories, resolveDirectories, selectWritableRoots, wrapFilesystem, wrapSandbox } from '../sandbox.js'

const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
const root = join(fixture, 'root')
const outside = join(fixture, 'outside')
mkdirSync(root)
mkdirSync(outside)
symlinkSync(outside, join(root, 'escape'), 'junction')
process.on('exit', () => {
  if (dirname(fixture) === resolve(process.cwd()) && basename(fixture).startsWith('.writable-test-')) {
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('workspace grants are combined only for an exact workspace identity', () => {
  const entries = [{ workspace: '/project/a', roots: ['/extra/a', '/extra/shared'] }, { workspace: '/project/b', roots: ['/extra/b'] }]
  assert.deepEqual(selectWritableRoots(['/global'], entries, '/project/a/'), ['/global', '/extra/a', '/extra/shared'])
  assert.deepEqual(selectWritableRoots(['/global'], entries, '/project/b'), ['/global', '/extra/b'])
  for (const workspace of ['/project', '/project/a/sub', undefined, 'relative']) assert.deepEqual(selectWritableRoots(['/global'], entries, workspace), ['/global'])
  assert.deepEqual(selectWritableRoots([], [{ workspace: 'C:\\Code\\One', roots: ['C:\\Extra'] }], 'c:/code/one', 'win32', { realpath: path => path }), ['C:\\Extra'])
  assert.deepEqual(selectWritableRoots(['/global'], [{ workspace: '/project/a/../b', roots: ['/extra/a'] }, { workspace: '/project/b', roots: ['/extra/b'] }], '/project/b'), ['/global'])
  assert.deepEqual(selectWritableRoots([], [{ workspace: '/', roots: ['/extra'] }], '/'), ['/extra'])
})

test('Windows workspace scopes match physical junction identity and reject ambiguity', () => {
  const entries = [{ workspace: 'C:\\work', roots: ['D:\\extra'] }]
  const options = { realpath: path => {
    if (['c:\\work', 'c:\\junction'].includes(path.toLowerCase())) return 'C:\\work'
    throw new Error('unavailable')
  } }
  assert.deepEqual(selectWritableRoots([], entries, 'C:\\junction', 'win32', options), ['D:\\extra'])
  assert.deepEqual(selectWritableRoots(['C:\\global'], entries, 'C:\\missing', 'win32', options), ['C:\\global'])
  assert.deepEqual(selectWritableRoots([], [...entries, { workspace: 'C:\\junction', roots: ['D:\\other'] }], 'C:\\work', 'win32', options), [])
  let lookedUp = false
  assert.deepEqual(selectWritableRoots([], entries, '\\\\server\\share\\work', 'win32', { realpath: () => { lookedUp = true; throw new Error('network') } }), [])
  assert.equal(lookedUp, false, 'reject a UNC workspace before attempting network resolution')
})

test('workspace-scoped shell grants use the current policy', async () => {
  const command = ['bash']
  const sandbox = wrapSandbox({ async confine() { return { argv: ['landlock-run', '--ro', '/', '--rw', '/tmp', '--', ...command] } } }, policy => selectWritableRoots([], [{ workspace: '/a', roots: [root] }], policy.workspaceRoot))
  if (process.platform !== 'linux') return
  assert.ok((await sandbox.confine(command, { mode: 'workspace-write', workspaceRoot: '/a' })).argv.includes(root))
  assert.ok(!(await sandbox.confine(command, { mode: 'workspace-write', workspaceRoot: '/b' })).argv.includes(root))
  assert.ok(!(await sandbox.confine(command, { mode: 'read-only', workspaceRoot: '/a' })).argv.includes(root))
})

test('only existing physical absolute directories are granted', () => {
  assert.deepEqual(resolveDirectories([root, root, '/', 'relative', join(root, 'escape'), join(root, 'missing')]), [root])
  assert.equal(containsDirectory(root, `${root}-sibling/file`), false)
  assert.equal(containsDirectory(root, join(root, 'child')), true)
})

test('filesystem delegates unchanged unless target matches a grant and mode permits it', async () => {
  const calls = []
  const inner = {
    async resolve(displayPath) {
      if (displayPath.includes('escape')) return { displayPath, targetKey: join(outside, 'file') }
      return { displayPath, targetKey: displayPath }
    },
    async writeText(...args) { calls.push(args); return 'ok' },
    async editText(...args) { calls.push(args); return 'ok' },
  }
  let directories = [root]
  const fs = wrapFilesystem(inner, () => directories, () => undefined)
  const policy = { mode: 'workspace-write', workspaceRoot: '/workspace' }
  await fs.writeText({ displayPath: join(root, 'file') }, 'x', undefined, undefined, policy)
  assert.equal(calls.at(-1)[4].workspaceRoot, root)
  await fs.editText({ displayPath: join(root, 'escape', 'file') }, {}, undefined, undefined, policy)
  assert.equal(calls.at(-1)[4], policy)
  const readOnly = { ...policy, mode: 'read-only' }
  await fs.writeText({ displayPath: join(root, 'file') }, 'x', undefined, undefined, readOnly)
  assert.equal(calls.at(-1)[4], readOnly)
  directories = []
  await fs.writeText({ displayPath: join(root, 'file') }, 'x', undefined, undefined, policy)
  assert.equal(calls.at(-1)[4], policy)
})

test('file writes do not retain a grant revoked while resolving the target', async () => {
  let finish, roots = [root], received
  const inner = {
    resolve: path => new Promise(resolve => { finish = () => resolve({ displayPath: path, targetKey: path }) }),
    writeText: async (...args) => { received = args },
  }
  const sandbox = wrapFilesystem(inner, () => roots, () => undefined)
  const policy = { mode: 'workspace-write', workspaceRoot: '/workspace' }
  const pending = sandbox.writeText({ displayPath: join(root, 'file') }, 'x', undefined, undefined, policy)
  roots = []
  finish()
  await pending
  assert.equal(received[4], policy)
})

test('an unavailable directory cannot gain authority during an in-flight confine', async () => {
  let finish, available = false
  const command = ['bash'], root = '/extra-test'
  const options = { platform: 'linux', realpath: path => { if (!available) throw new Error('missing'); return path }, stat: () => ({ isDirectory: () => true }) }
  const sandbox = wrapSandbox({ confine: () => new Promise(resolve => { finish = resolve }) }, () => [root], () => {}, () => false, options)
  const pending = sandbox.confine(command, { mode: 'workspace-write', workspaceRoot: '/workspace' })
  available = true
  finish({ argv: ['landlock-run', '--ro', '/', '--rw', '/tmp', '--', ...command] })
  assert.ok(!(await pending).argv.includes(root))
})

test('Linux runner grants preserve original command and refuse unknown dialects', () => {
  const command = ['bash', '-c', 'echo --']
  const bwrap = { argv: ['bwrap', '--ro-bind', '/', '/', '--unshare-pid', '--', ...command], enforcement: 'full' }
  assert.deepEqual(grantLinuxDirectories(bwrap, command, [root], 'linux').argv,
    ['bwrap', '--ro-bind', '/', '/', '--unshare-pid', '--bind', root, root, '--', ...command])
  const landlock = { argv: ['landlock-run', '--ro', '/', '--rw', '/tmp', '--', ...command] }
  assert.deepEqual(grantLinuxDirectories(landlock, command, [root], 'linux').argv,
    ['landlock-run', '--ro', '/', '--rw', '/tmp', '--rw', root, '--', ...command])
  assert.equal(grantLinuxDirectories({ argv: ['unknown', '--', ...command] }, command, [root], 'linux'), undefined)
  assert.equal(grantLinuxDirectories({ argv: ['unknown', '--ro', '/', '--rw', '/tmp', '--', ...command] }, command, [root], 'linux'), undefined)
  assert.equal(grantLinuxDirectories({ argv: ['unknown', '--ro-bind', '/', '/', '--unshare-pid', '--', ...command] }, command, [root], 'linux'), undefined)
  assert.equal(grantLinuxDirectories({ argv: ['bwrap', '--ro-bind', '/', '/', '--unshare-pid', '--', 'inner', '--', ...command] }, command, [root], 'linux'), undefined)
  assert.equal(grantLinuxDirectories({ argv: ['bwrap', '--ro-bind', '/', '/', '--dev', '--unshare-pid', '--', ...command] }, command, [root], 'linux'), undefined)
  assert.equal(grantLinuxDirectories({ argv: ['landlock-run', '--ro', '/', '--', 'inner', '--rw', '/tmp', '--', ...command] }, command, [root], 'linux'), undefined)
  assert.equal(grantLinuxDirectories(bwrap, command, [root], 'win32'), undefined)
  assert.equal(grantLinuxDirectories(bwrap, ['other'], [root], 'linux'), undefined)
})

test('macOS Seatbelt grant preserves profile and quotes paths', () => {
  const command = ['bash', '-c', 'true']
  const profile = '(version 1) (allow default) (deny file-write*)'
  const original = { argv: ['/usr/bin/sandbox-exec', '-p', profile, '--', ...command], enforcement: 'full' }
  const result = grantSeatbeltDirectories(original, command, ['/some/dir"quote'], 'darwin')
  assert.equal(result.argv[2], `${profile} (allow file-write* (subpath "/some/dir\\\"quote"))`)
  assert.deepEqual(result.argv.slice(3), ['--', ...command])
  assert.equal(grantSeatbeltDirectories(original, command, ['/some/dir'], 'linux'), undefined)
  assert.equal(grantSeatbeltDirectories({ argv: ['unknown', '-p', profile, '--', ...command] }, command, ['/some/dir'], 'darwin'), undefined)
})

test('Windows shell widening honors enablement and rejects unknown profiles', async () => {
  const command = ['powershell.exe', '-Command', 'Write-Output test']
  const policy = { mode: 'workspace-write', workspaceRoot: 'C:\\workspace' }
  const argv = [process.execPath, 'C:\\dsh\\node_modules\\@deepseek-ai\\dsh-sandbox-windows-acl\\lib\\runner.js', '--workspace', 'C:\\workspace', '--temp', 'C:\\temp', '--mode', 'workspace-write', '--', ...command]
  const inner = { confine: () => ({ argv, enforcement: 'partial' }) }
  const options = { platform: 'win32', realpath: path => path, stat: () => ({ isDirectory: () => true }) }
  const roots = () => ['C:\\shared', 'D:\\extra']
  const disabled = wrapSandbox(inner, roots, () => {}, () => false, options)
  assert.deepEqual(disabled.confine(command, policy).argv, argv)
  const enabled = wrapSandbox(inner, roots, () => {}, () => true, options)
  const result = enabled.confine(command, policy)
  assert.equal(typeof result.then, 'undefined', 'synchronous providers stay synchronous')
  assert.ok(result.argv.includes('--additional-root'))
  assert.deepEqual(result.argv.slice(-command.length), command)
  const unknown = wrapSandbox({ confine: () => ({ argv: ['unexpected', '--', ...command] }) }, roots, () => {}, () => true, options)
  assert.throws(() => unknown.confine(command, policy), { code: 'SANDBOX_UNAVAILABLE' })
  assert.equal(unknown.confine(command, { ...policy, mode: 'read-only' }).argv[0], 'unexpected')
  const asyncProvider = wrapSandbox({ async confine() { return { argv } } }, roots, () => {}, () => true, options)
  assert.ok((await asyncProvider.confine(command, policy)).argv.includes('--additional-root'))
  let called = false
  const unreachable = { ...options, realpath: path => { if (path.startsWith('\\\\')) throw new Error('network unavailable'); return path } }
  const unc = wrapSandbox({ confine: () => { called = true; return { argv } } }, () => ['D:\\extra', '\\\\server\\share\\data'], () => {}, () => true, unreachable)
  assert.throws(() => unc.confine(command, policy), { code: 'SANDBOX_UNAVAILABLE', message: /UNC/ })
  assert.equal(called, false, 'reject UNC before the upstream provider mutates any ACL')
  const uncWorkspace = wrapSandbox({ confine: () => { called = true; return { argv } } }, roots, () => {}, () => true, options)
  assert.throws(() => uncWorkspace.confine(command, { ...policy, workspaceRoot: '\\\\server\\share\\work' }), { code: 'SANDBOX_UNAVAILABLE', message: /workspace/ })
  const networkAlias = wrapSandbox({ confine: () => { called = true; return { argv } } }, roots, () => {}, () => true, { ...options, realpath: path => path === 'C:\\network-link' ? '\\\\server\\share\\work' : path })
  assert.throws(() => networkAlias.confine(command, { ...policy, workspaceRoot: 'C:\\network-link' }), { code: 'SANDBOX_UNAVAILABLE', message: /workspace/ })
  assert.equal(called, false, 'reject network workspace before the upstream provider mutates any ACL')
  const noRoots = wrapSandbox({ confine: () => { called = true; return { argv } } }, () => [], () => {}, () => true, options)
  assert.throws(() => noRoots.confine(command, { ...policy, workspaceRoot: '\\\\server\\share\\work' }), { code: 'SANDBOX_UNAVAILABLE', message: /workspace/ })
  assert.equal(called, false, 'reject unsupported workspace even without selected extra roots')
  assert.deepEqual(noRoots.confine(command, policy).argv, argv)
  assert.equal(called, true, 'valid single-root workspaces still use the upstream sandbox')
})

test('sandbox wrapper preserves read-only policy and reports unsupported runners', async () => {
  const command = ['bash']
  const result = { argv: ['unknown', '--', ...command] }
  const warnings = []
  const sandbox = wrapSandbox({ async confine() { return result } }, () => [root], value => warnings.push(value))
  assert.equal(await sandbox.confine(command, { mode: 'read-only' }), result)
  assert.equal(await sandbox.confine(command, { mode: 'workspace-write' }), result)
  assert.equal(await sandbox.confine(command, { mode: 'workspace-write' }), result)
  assert.equal(warnings.length, 1)
})
