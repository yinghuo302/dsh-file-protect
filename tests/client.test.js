import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

test('client bundle and manifest declare the same module identity', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.doesNotThrow(() => new vm.Script(source))
  assert.ok(source.includes(`id: '${manifest.name}'`))
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  for (const field of ['writableRoots', 'hiddenPaths', 'protectSensitiveNames', 'maskSecrets']) {
    assert.ok(source.includes(`path: ['${field}']`), `${field} must be saved in the settings form`)
  }
})
