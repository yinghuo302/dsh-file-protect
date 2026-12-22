import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, Config } from '../index.js'

test('plugin config defaults to no roots and registers a disposable Cordis hook', () => {
  assert.ok(Config)
  let listener
  const warnings = []
  const ctx = {
    on(name, callback) { assert.equal(name, 'internal/get'); listener = callback },
    effect(callback) { return callback() },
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
  apply({ on() {}, effect(callback) { return callback() }, sandboxPolicy: {}, logger: { warn(message) { warnings.push(message) } } }, {})
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /unavailable/)
})
