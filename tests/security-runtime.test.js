import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { apply, Config } from '../index.js'

const appDir = process.env.DSH_APP_DIR
const fakeKey = 'sk-' + 'z'.repeat(28)

test('real DSH tool pipeline denies hidden paths and masks result values', { skip: !appDir }, async () => {
  const fixture = mkdtempSync(join(process.cwd(), '.security-runtime-'))
  const hidden = join(fixture, 'private')
  mkdirSync(hidden)
  const moduleUrl = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
  const { Context, Service } = await import(moduleUrl('cordis'))
  const { ToolRuntime } = await import(moduleUrl('dsh-tools'))
  const root = new Context()
  class Policy extends Service {
    constructor(ctx) { super(ctx, 'sandboxPolicy'); this.defaultMode = 'workspace-write' }
    resolve() { return { mode: 'workspace-write', workspaceRoot: fixture } }
  }
  class Prompt extends Service {
    constructor(ctx) { super(ctx, 'systemPrompt') }
    tools() { return () => {} }
  }
  try {
    await root.plugin(Policy)
    await root.plugin(Prompt)
    await root.plugin(ToolRuntime)
    const base = { writableRoots: [hidden], hiddenPaths: [hidden], protectSensitiveNames: true, maskSecrets: true }
    const plugin = await root.plugin(Object.assign(apply, { inject: ['sandboxPolicy'], Config }), base)
    let calls = 0
    await root.plugin(Object.assign(ctx => {
      ctx.tools.register({
        name: 'read', description: 'test read',
        parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] },
        output: {
          schema: { type: 'object', properties: { text: { type: 'string' }, api_key: { type: 'string' } }, required: ['text', 'api_key'] },
          render: (_args, value) => [{ type: 'text', text: `${value.text} ${JSON.stringify({ api_key: value.api_key })}` }],
        },
        async execute() { calls++; return { text: `ordinary ${fakeKey}`, api_key: 'abcdefghijklmnopqrst' } },
        finalizeContent(_exec, result) {
          return result.isError ? undefined : [{ type: 'text', text: result.value.text }]
        },
      })
    }, { inject: ['tools'] }))
    const tools = root.get('tools')
    const run = file_path => tools.execute({ name: 'read', callId: 'test-call', arguments: { file_path }, signal: new AbortController().signal })
    const denied = await run(join(hidden, 'file.txt'))
    assert.equal(denied.isError, true)
    assert.equal(calls, 0)
    const redacted = await run(join(fixture, 'ordinary.txt'))
    assert.equal(redacted.isError, false)
    assert.equal(calls, 1)
    assert.ok(!JSON.stringify(redacted).includes(fakeKey))
    assert.ok(!JSON.stringify(redacted).includes('abcdefghijklmnopqrst'))
    assert.match(redacted.content[0].text, /redacted/)
    assert.match(redacted.value.text, /redacted/)
    assert.match(redacted.value.api_key, /redacted/)
    const npmrcDenied = await run(join(fixture, '.npmrc'))
    assert.equal(npmrcDenied.isError, true)
    assert.match(JSON.stringify(npmrcDenied), /npmrc/)
    assert.equal(calls, 1)
    plugin.update({ ...base, disabledNameRuleIds: ['npmrc'], disabledMaskRuleIds: ['openai-or-anthropic-key'] })
    await plugin.await()
    const adjusted = await run(join(fixture, '.npmrc'))
    assert.equal(adjusted.isError, false)
    assert.equal(calls, 2)
    assert.ok(JSON.stringify(adjusted).includes(fakeKey), 'the selected format rule was explicitly disabled')
    assert.ok(!JSON.stringify(adjusted).includes('abcdefghijklmnopqrst'), 'other structured-field masking remains active')
    const stillHidden = await run(join(hidden, 'file.txt'))
    assert.equal(stillHidden.isError, true)
    assert.equal(calls, 2)
    plugin.update({ ...base, extraNameRules: ['**'] })
    await plugin.await()
    const invalid = await run(join(fixture, 'normal.txt'))
    assert.equal(invalid.isError, true)
    assert.equal(calls, 2, 'invalid live rule configuration must fail closed')
    await plugin.dispose()
    const afterUnload = await run(join(hidden, 'file.txt'))
    assert.equal(afterUnload.isError, false)
    assert.equal(calls, 3)
  } finally {
    await root.fiber.dispose()
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.security-runtime-')) throw new Error('unexpected fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})
