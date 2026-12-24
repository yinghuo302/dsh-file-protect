import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { Config } from '../index.js'

test('client bundle and manifest declare the same module identity', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.doesNotThrow(() => new vm.Script(source))
  assert.ok(source.includes(`id: '${manifest.name}'`))
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(source.includes("scope.inject(['uiSession']"))
  assert.ok(source.includes("name: 'sidebar.footer.action', id: 'writable-workspace-folders'"))
  assert.ok(source.includes("'aria-modal': true"))
  assert.ok(source.includes('row?.retainedBy?.mainView > 0'))
  assert.ok(source.includes('pickerEpoch.current'))
  for (const field of ['writableRoots', 'workspaceRoots', 'hiddenPaths', 'protectSensitiveNames', 'maskSecrets', 'windowsShellExperimental']) {
    assert.ok(source.includes(`path: ['${field}']`), `${field} must be saved in the settings form`)
  }
})

test('host Config schema advertises its own path style', () => {
  const schema = Config.toJSON(), root = schema.refs[schema.uid]
  assert.equal(schema.refs[root.dict.hiddenPaths].meta.description, `Host path style: ${process.platform === 'win32' ? 'win32' : 'posix'}`)
})

test('settings dictionaries cover the same labels and static references', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const keysFor = locale => {
    const match = source.match(new RegExp(`register\\(namespace, '${locale}', \\{([\\s\\S]*?)\\}\\)`))
    assert.ok(match, `${locale} dictionary must exist`)
    return new Set([...match[1].matchAll(/\b([A-Za-z][A-Za-z0-9]*):\s*'/g)].map(part => part[1]))
  }
  const chinese = keysFor('zh')
  const english = keysFor('en')
  assert.deepEqual([...chinese].sort(), [...english].sort())
  for (const match of source.matchAll(/\bt\('([A-Za-z][A-Za-z0-9]*)'\)/g)) {
    assert.ok(chinese.has(match[1]), `${match[1]} must be translated`)
  }
})
