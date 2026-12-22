import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { containsDirectory, grantLinuxDirectories, grantSeatbeltDirectories, resolveDirectories, wrapFilesystem, wrapSandbox } from '../sandbox.js'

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

test('Linux runner grants preserve original command and refuse unknown dialects', () => {
  const command = ['bash', '-c', 'echo --']
  const bwrap = { argv: ['bwrap', '--ro-bind', '/', '/', '--unshare-pid', '--', ...command], enforcement: 'full' }
  assert.deepEqual(grantLinuxDirectories(bwrap, command, [root], 'linux').argv,
    ['bwrap', '--ro-bind', '/', '/', '--unshare-pid', '--bind', root, root, '--', ...command])
  const landlock = { argv: ['landlock-run', '--ro', '/', '--rw', '/tmp', '--', ...command] }
  assert.deepEqual(grantLinuxDirectories(landlock, command, [root], 'linux').argv,
    ['landlock-run', '--ro', '/', '--rw', '/tmp', '--rw', root, '--', ...command])
  assert.equal(grantLinuxDirectories({ argv: ['unknown', '--', ...command] }, command, [root], 'linux'), undefined)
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
