import { test } from 'node:test'
import assert from 'node:assert/strict'
import { win32 } from 'node:path'
import { containsDirectory, resolveDirectories, wrapFilesystem } from '../sandbox.js'

test('Windows roots require a physical fully qualified non-root directory', () => {
  const lookedUp = []
  const options = {
    platform: 'win32',
    realpath(path) {
      lookedUp.push(path)
      if (path.toLowerCase() === 'c:\\shared\\link') return 'C:\\elsewhere'
      if (path.toLowerCase() === 'c:\\shared\\missing') throw new Error('missing')
      return path.toUpperCase()
    },
    stat: () => ({ isDirectory: () => true }),
  }
  const paths = ['C:\\shared', 'c:/SHARED', 'C:\\', 'C:relative', '\\rooted',
    '\\\\server\\share', '\\\\server\\share\\data', '\\\\?\\C:\\device',
    'C:\\shared\\link', 'C:\\shared\\missing', 'C:\\shared\\bad\nname']
  assert.deepEqual(resolveDirectories(paths, options), ['C:\\SHARED', '\\\\SERVER\\SHARE\\DATA'])
  assert.ok(!lookedUp.includes('C:\\'))
  assert.ok(!lookedUp.some(path => path.startsWith('\\\\?\\')))
})

test('Windows filesystem wrapper grants configured directories only in workspace-write', async () => {
  const calls = []
  const inner = {
    async resolve(path) { return { displayPath: path, targetKey: path } },
    async writeText(...args) { calls.push(args) },
    async editText(...args) { calls.push(args) },
  }
  const fs = wrapFilesystem(inner, () => ['C:\\Shared'], () => undefined, {
    platform: 'win32', realpath: path => path, stat: () => ({ isDirectory: () => true }),
  })
  const policy = { mode: 'workspace-write', workspaceRoot: 'C:\\workspace' }
  await fs.writeText({ displayPath: 'c:\\shared\\child.txt' }, 'ok', undefined, undefined, policy)
  assert.equal(calls.at(-1)[4].workspaceRoot, 'C:\\Shared')
  await fs.editText({ displayPath: 'C:\\SharedSibling\\file.txt' }, {}, undefined, undefined, policy)
  assert.equal(calls.at(-1)[4], policy)
  const readOnly = { ...policy, mode: 'read-only' }
  await fs.writeText({ displayPath: 'C:\\Shared\\child.txt' }, 'no', undefined, undefined, readOnly)
  assert.equal(calls.at(-1)[4], readOnly)
})

test('Windows containment handles case, separators, siblings and other volumes', () => {
  assert.equal(containsDirectory('C:\\Shared', 'c:\\shared\\child\\file', 'win32'), true)
  assert.equal(containsDirectory('C:\\Shared', 'C:\\SharedSibling\\file', 'win32'), false)
  assert.equal(containsDirectory('C:\\Shared', 'D:\\Shared\\file', 'win32'), false)
  assert.equal(containsDirectory('\\\\srv\\share\\data', '\\\\SRV\\SHARE\\data\\file', 'win32'), true)
  assert.equal(containsDirectory('\\\\srv\\share\\data', '\\\\srv\\other\\data\\file', 'win32'), false)
  assert.equal(win32.isAbsolute('C:relative'), false)
})
