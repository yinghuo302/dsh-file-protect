import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, Config } from '../index.js'

test('plugin config defaults to no roots and registers a disposable Cordis hook', () => {
  assert.ok(Config)
  const defaults = Config({})
  assert.deepEqual(defaults.workspaceRoots.get(), [])
  assert.equal(defaults.windowsShellExperimental.get(), false)
  assert.deepEqual(defaults.hiddenPaths.get(), [])
  assert.equal(defaults.protectSensitiveNames.get(), true)
  assert.equal(defaults.maskSecrets.get(), true)
  const configured = Config({ protectSensitiveNames: false, maskSecrets: false })
  assert.equal(configured.protectSensitiveNames.get(), false)
  assert.equal(configured.maskSecrets.get(), false)
  let listener
  const warnings = []
  const ctx = {
    on(name, callback) { assert.equal(name, 'internal/get'); listener = callback },
    effect(callback) { return callback() },
    inject() {},
    provide() {},
    logger: { warn(message) { warnings.push(message) } },
    get sandboxPolicy() {
      return listener(this, 'sandboxPolicy', undefined, () => ({ resolve: () => ({ mode: 'read-only', workspaceRoot: '/' }) }))
    },
  }
  apply(ctx, { writableRoots: { get: () => [] } })
  assert.equal(warnings.length, 0)
  const untouched = { value: 1 }
  assert.equal(listener(ctx, 'another-service', undefined, () => untouched), untouched)
  assert.throws(() => listener(ctx, 'fs', undefined, () => { throw new Error('original failure') }), /original failure/)
})

test('plugin reports when its internal hook is unavailable', () => {
  const warnings = []
  apply({ on() {}, inject() {}, provide() {}, effect(callback) { return callback() }, sandboxPolicy: {}, logger: { warn(message) { warnings.push(message) } } }, {})
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /unavailable/)
})
