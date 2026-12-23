import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { createSecurityGuard, createSecurityPostHandler, maskCredentialText, sanitizeValue } from '../security.js'

const syntheticKey = 'sk-' + 'a'.repeat(28)
const settings = { hiddenPaths: [], protectSensitiveNames: true, maskSecrets: true }

test('hidden paths and built-in names deny common file and command requests', () => {
  const fixture = mkdtempSync(join(process.cwd(), '.security-test-'))
  const hidden = join(fixture, 'private')
  const alias = join(fixture, 'alias')
  mkdirSync(hidden)
  symlinkSync(hidden, alias, 'junction')
  try {
    let current = { ...settings, hiddenPaths: [hidden] }
    const guard = createSecurityGuard(() => current)
    assert.match(guard({ name: 'read', arguments: { file_path: join(hidden, 'data.txt') } }), /阻止/)
    assert.match(guard({ name: 'read', arguments: { file_path: join(alias, 'data.txt') } }), /阻止/)
    assert.match(guard({ name: 'bash', arguments: { command: `cat ${hidden}/data.txt` } }), /阻止/)
    assert.match(guard({ name: 'glob', arguments: { pattern: `${hidden}/*` } }), /阻止/)
    assert.match(guard({ name: 'grep', arguments: { path: hidden, pattern: 'example' } }), /阻止/)
    assert.match(guard({ name: 'run_code', arguments: { code: `readFile('${hidden}/data.txt')` } }), /阻止/)
    assert.match(guard({ name: 'read', arguments: { file_path: join(fixture, '.env') } }), /阻止/)
    assert.match(guard({ name: 'read', arguments: { file_path: join(fixture, '.env.test') } }), /阻止/)
    assert.match(guard({ name: 'read', arguments: { file_path: join(fixture, '.env.default') } }), /阻止/)
    assert.equal(guard({ name: 'read', arguments: { file_path: join(fixture, '.env.example') } }), undefined)
    current = { ...settings, hiddenPaths: [hidden, join(fixture, '.env.example')] }
    assert.match(guard({ name: 'read', arguments: { file_path: join(fixture, '.env.example') } }), /阻止/)
    assert.equal(guard({ name: 'read', arguments: { file_path: join(fixture, 'private-other.txt') } }), undefined)
    const listed = sanitizeValue({ paths: [join(hidden, 'data.txt'), join(fixture, 'private-other.txt')] }, current)
    assert.ok(!JSON.stringify(listed.value).includes(join(hidden, 'data.txt')))
    assert.equal(listed.value.paths[1], join(fixture, 'private-other.txt'))
    current = { ...settings, hiddenPaths: [], protectSensitiveNames: false }
    assert.equal(guard({ name: 'read', arguments: { file_path: join(fixture, '.env') } }), undefined)
    current = { ...settings, hiddenPaths: [hidden + ' '] }
    assert.match(guard({ name: 'read', arguments: { file_path: join(hidden + ' ', 'file') } }), /配置或路径检查失败/)
    current = { ...settings, hiddenPaths: ['relative-path'] }
    assert.match(guard({ name: 'read', arguments: { file_path: 'ordinary.txt' } }), /配置或路径检查失败/)
    current = { ...settings, hiddenPaths: 'bad-config' }
    assert.match(guard({ name: 'read', arguments: { file_path: 'ordinary.txt' } }), /配置或路径检查失败/)
  } finally {
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.security-test-')) throw new Error('unexpected fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('search results hide matching relative paths and preserve unrelated siblings', () => {
  const cwd = process.cwd()
  const folder = join(cwd, 'folder')
  const config = { ...settings, hiddenPaths: [join(folder, 'private')] }
  const agent = { session: { header: { cwd } } }
  const relativeResult = sanitizeValue({ paths: ['folder/private', 'folder/private/file', 'backup/private', 'folder/private-other'] }, config, { name: 'glob', arguments: {}, agent })
  assert.deepEqual(relativeResult.value.paths, ['[hidden]', '[hidden]', 'backup/private', 'folder/private-other'])
  const listing = sanitizeValue('private  public', config, { name: 'bash', arguments: { workdir: folder }, agent })
  assert.equal(listing.value, '[hidden]')
  const spaced = { ...settings, hiddenPaths: [join(folder, 'private data')] }
  const line = sanitizeValue('folder/private data/file name.txt:1: needle', spaced, { name: 'grep', arguments: { path: cwd }, agent })
  assert.equal(line.value, '[hidden]')
  const traversal = sanitizeValue('folder/other/../private data/file.txt:1: needle', spaced, { name: 'grep', arguments: { path: cwd }, agent })
  assert.equal(traversal.value, '[hidden]')
  const spacedAncestor = { ...settings, hiddenPaths: [join(folder, 'private data', 'nested')] }
  const nested = sanitizeValue('folder/other/../private data/nested/file.txt:1: needle', spacedAncestor, { name: 'grep', arguments: { path: cwd }, agent })
  assert.equal(nested.value, '[hidden]')
  const noBase = createSecurityPostHandler(() => config)
  return noBase({ name: 'grep', arguments: {} }, { isError: false, value: 'folder/private/file', content: [] }, async () => ({ kind: 'accept' })).then(result => assert.equal(result.kind, 'block'))
})

test('credential masking covers text, nested values and incomplete private-key blocks', () => {
  const input = { nested: ['before ' + syntheticKey + ' after', '-----BEGIN PRIVATE KEY-----\npartial'], number: 9 }
  const cleaned = sanitizeValue(input, settings)
  assert.equal(cleaned.changed, true)
  assert.equal(cleaned.value.number, 9)
  assert.ok(!JSON.stringify(cleaned.value).includes(syntheticKey))
  assert.ok(!JSON.stringify(cleaned.value).includes('partial'))
  assert.deepEqual(sanitizeValue({ text: 'const api_key = process.env.API_KEY' }, settings), { value: { text: 'const api_key = process.env.API_KEY' }, changed: false })
  const opaque = 'abcdefghijklmnopqrst'
  const keyed = sanitizeValue({ api_key: opaque, access_token: opaque, refreshToken: opaque, nested: { token: opaque } }, settings)
  assert.ok(!JSON.stringify(keyed.value).includes(opaque))
  assert.equal(sanitizeValue({ api_key: opaque }, { ...settings, maskSecrets: false }).value.api_key, opaque)
  assert.equal(sanitizeValue({ api_key: 'process.env.API_KEY' }, settings).value.api_key, '[redacted:assignment]')
  assert.equal(sanitizeValue({ api_key: 'exampleActualCredential123456' }, settings).value.api_key, '[redacted:assignment]')
  assert.equal(sanitizeValue({ api_key: '<abc1234567890' }, settings).value.api_key, '[redacted:assignment]')
  assert.equal(sanitizeValue({ password: 'short' }, settings).value.password, '[redacted:assignment]')
})

test('contextual masking protects bearer tokens, assignments and connection URLs', () => {
  const value = 'private-value-1234567890'
  assert.ok(!maskCredentialText(`Authorization: Bearer ${value}`).includes(value))
  assert.ok(!maskCredentialText(`API_KEY="${value}"`).includes(value))
  assert.ok(!maskCredentialText(`{"api_key":"${value}"}`).includes(value))
  assert.ok(!maskCredentialText('api_key=exampleActualCredential123456').includes('exampleActualCredential123456'))
  assert.ok(!maskCredentialText(`https://user:${value}@example.invalid/db`).includes(value))
  assert.equal(maskCredentialText('const api_key = process.env.API_KEY'), 'const api_key = process.env.API_KEY')
  assert.equal(maskCredentialText('token = "example-placeholder"'), 'token = "example-placeholder"')
})

test('post policy redacts structured values and blocks unsafe contexts', async () => {
  const post = createSecurityPostHandler(() => settings)
  const result = { isError: false, value: { text: syntheticKey, api_key: 'abcdefghijklmnopqrst' }, content: [{ type: 'text', text: syntheticKey }] }
  const decision = await post({}, result, async () => ({ kind: 'accept' }))
  assert.equal(decision.kind, 'accept')
  assert.ok(!JSON.stringify(decision).includes(syntheticKey))
  assert.ok(!JSON.stringify(decision).includes('abcdefghijklmnopqrst'))
  assert.match(decision.value.text, /redacted/)
  const replacedContent = await post({}, result, async () => ({ kind: 'accept', content: [{ type: 'text', text: 'other policy result' }] }))
  assert.equal(replacedContent.kind, 'block')
  const unsafeContext = { ...result, additionalContexts: [{ content: [{ type: 'text', text: syntheticKey }] }] }
  const rejected = await post({}, unsafeContext, async () => ({ kind: 'accept' }))
  assert.equal(rejected.kind, 'block')
  assert.ok(!JSON.stringify(rejected).includes(syntheticKey))
})

test('post policy handles downstream replacement, errors, and invalid config safely', async () => {
  const post = createSecurityPostHandler(() => settings)
  const result = { isError: false, value: 'safe', content: [{ type: 'text', text: 'safe' }] }
  const replaced = await post({}, result, async () => ({ kind: 'accept', value: syntheticKey }))
  assert.ok(!JSON.stringify(replaced).includes(syntheticKey))
  const failure = await post({}, { isError: true, content: [], error: { message: syntheticKey } }, async () => ({ kind: 'accept' }))
  assert.equal(failure.kind, 'block')
  const numericSecret = { isError: false, value: { password: 1234 }, content: [] }
  assert.equal((await post({}, numericSecret, async () => ({ kind: 'accept' }))).kind, 'block')
  const invalid = createSecurityPostHandler(() => ({ ...settings, hiddenPaths: ['bad'] }))
  assert.equal((await invalid({}, result, async () => ({ kind: 'accept' }))).kind, 'block')
  const oversized = { isError: false, value: 'a'.repeat(1_000_001), content: [] }
  assert.equal((await post({}, oversized, async () => ({ kind: 'accept' }))).kind, 'block')
})
