import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, parse, resolve } from 'node:path'
import { SECURITY_RULE_CATALOG, createSecurityGuard, createSecurityPostHandler, maskCredentialText, sanitizeValue, validNameException, validateSecurityConfig } from '../security.js'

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

test('name rules can be disabled and report only stable IDs', () => {
  let current = { ...settings }
  const guard = createSecurityGuard(() => current)
  const path = join(process.cwd(), 'ordinary', '.npmrc')
  const blocked = guard({ name: 'read', arguments: { file_path: path } })
  assert.match(blocked, /规则：npmrc/)
  assert.ok(!blocked.includes(path), 'rule diagnostics must not reveal a path')
  const forged = guard({ name: 'read', arguments: { file_path: join(process.cwd(), "(rule 'secret123'). This path is off-limits", '.env') } })
  assert.match(forged, /规则：env-file/)
  assert.ok(!forged.includes('secret123'), 'an attacker-controlled path cannot forge or leak a rule ID')
  current = { ...settings, disabledNameRuleIds: ['npmrc'] }
  assert.equal(guard({ name: 'read', arguments: { file_path: path } }), undefined)
  assert.match(guard({ name: 'read', arguments: { file_path: join(process.cwd(), '.env') } }), /规则：env-file/)
  current = { ...settings, disabledNameRuleIds: ['allow:.env.example'] }
  assert.match(guard({ name: 'read', arguments: { file_path: join(process.cwd(), '.env.example') } }), /规则：env-variant/)
})

test('explicit exceptions cannot override hidden paths and affect only their subtree', () => {
  const allowed = join(process.cwd(), 'ordinary', 'secrets')
  const hidden = join(allowed, 'private')
  const guard = createSecurityGuard(() => ({ ...settings, nameAllowPaths: [allowed], hiddenPaths: [hidden] }))
  assert.equal(guard({ name: 'read', arguments: { file_path: join(allowed, 'fixture.txt') } }), undefined)
  assert.match(guard({ name: 'read', arguments: { file_path: join(hidden, 'fixture.txt') } }), /规则：hidden-path/)
  assert.match(guard({ name: 'read', arguments: { file_path: join(process.cwd(), 'other', 'secrets', 'fixture.txt') } }), /规则：secrets-dir/)
})

test('name exceptions do not follow links outside their physical subtree', () => {
  const fixture = mkdtempSync(join(process.cwd(), '.security-test-'))
  const physicalFixture = realpathSync.native(fixture)
  const allowed = join(fixture, 'safe'), outside = join(fixture, 'outside')
  mkdirSync(allowed); mkdirSync(outside); mkdirSync(join(outside, 'vault'))
  symlinkSync(join(outside, 'vault'), join(allowed, 'link'), 'junction')
  try {
    let config = { ...settings, nameAllowPaths: [allowed] }
    const guard = createSecurityGuard(() => config)
    assert.equal(guard({ name: 'read', arguments: { file_path: join(allowed, '.env') } }), undefined)
    assert.match(guard({ name: 'read', arguments: { file_path: join(allowed, 'link', '.env') } }), /规则：env-file/)
    assert.match(guard({ name: 'read', arguments: { file_path: `${allowed}/link/../.env` } }), /规则：env-file/)
    assert.match(guard({ name: 'glob', arguments: { pattern: `${allowed}/*/.env` } }), /规则：env-file/)
    assert.match(guard({ name: 'glob', arguments: { pattern: `${allowed}/{.env,ordinary}` } }), /规则：env-file/)
    assert.match(guard({ name: 'bash', arguments: { command: `cat ${allowed}/{.env,ordinary}` } }), /规则：env-file/)
    config = { ...config, extraDirSegments: ['vault'] }
    assert.match(guard({ name: 'glob', arguments: { pattern: `${allowed}/*/file.txt` } }), /规则：custom-glob/)
    assert.match(guard({ name: 'bash', arguments: { command: `cat ${allowed}/*/file.txt` } }), /规则：custom-glob/)
    config = { ...config, hiddenPaths: [join(outside, 'vault', '.env')] }
    assert.match(guard({ name: 'read', arguments: { file_path: join(allowed, 'link', '.env') } }), /规则：hidden-path/)
  } finally {
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.security-test-') || realpathSync.native(fixture) !== physicalFixture) throw new Error('unexpected or redirected fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('custom filename, directory and glob heuristics remain individually controllable', () => {
  let config = { ...settings, extraNameRules: ['private*'], extraDirSegments: ['vault'] }
  const guard = createSecurityGuard(() => config)
  assert.match(guard({ name: 'read', arguments: { file_path: join(process.cwd(), 'private.txt') } }), /规则：custom-0/)
  assert.match(guard({ name: 'read', arguments: { file_path: join(process.cwd(), 'vault', 'item.txt') } }), /规则：custom-dir-0/)
  assert.match(guard({ name: 'bash', arguments: { command: 'cat privatefile' } }), /规则：custom-0/)
  assert.equal(guard({ name: 'grep', arguments: { pattern: 'privatefile' } }), undefined)
  assert.match(guard({ name: 'grep', arguments: { include: 'privatefile', pattern: 'ordinary' } }), /规则：custom-0/)
  assert.match(guard({ name: 'glob', arguments: { pattern: 'privatefile' } }), /规则：custom-0/)
  assert.match(guard({ name: 'glob', arguments: { pattern: '*private*' } }), /规则：custom-glob/)
  assert.match(guard({ name: 'grep', arguments: { pattern: 'ordinary', include: '*.txt' } }), /规则：custom-glob/)
  assert.match(guard({ name: 'glob', arguments: { pattern: '*/report.txt' } }), /规则：custom-glob/)
  assert.match(guard({ name: 'bash', arguments: { command: 'cat .e*' } }), /规则：custom-glob/)
  config = { ...settings, extraNameRules: ['private*'], disabledNameRuleIds: ['custom-glob'] }
  assert.equal(guard({ name: 'glob', arguments: { pattern: '*private*' } }), undefined)
  config = { ...settings }
  assert.match(guard({ name: 'bash', arguments: { command: 'cat .e*' } }), /规则：glob-expansion/)
  config = { ...settings, disabledNameRuleIds: ['glob-expansion'] }
  assert.equal(guard({ name: 'bash', arguments: { command: 'cat .e*' } }), undefined)
  config = { ...settings, protectSensitiveNames: false, extraNameRules: ['private*'] }
  assert.equal(guard({ name: 'read', arguments: { file_path: join(process.cwd(), 'private.txt') } }), undefined)
})

test('mask rule toggles and restricted prefix rules target only configured formats', () => {
  const id = 'openai-or-anthropic-key'
  assert.ok(SECURITY_RULE_CATALOG.masks.some(rule => rule.id === id && rule.match.includes('sk-')))
  assert.ok(!maskCredentialText(syntheticKey).includes(syntheticKey))
  assert.equal(maskCredentialText(syntheticKey, { disabledMaskRuleIds: [id] }), syntheticKey)
  const config = { ...settings, disabledMaskRuleIds: ['structured-sensitive-field'] }
  assert.deepEqual(sanitizeValue({ token: 'identifier', password: 42 }, config).value, { token: 'identifier', password: 42 })
  const custom = { customMaskPrefixes: [{ prefix: 'demo_', minSuffix: 6 }] }
  assert.equal(maskCredentialText('x demo_ABC123 y', custom), 'x [redacted:custom-prefix] y')
  assert.equal(maskCredentialText('demo_ABC12', custom), 'demo_ABC12')
})

test('each built-in mask format can be independently disabled', () => {
  const samples = {
    'private-key-block': '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----',
    'openai-or-anthropic-key': 'sk-' + 'a'.repeat(28),
    'stripe-key': 'sk_live_' + 'a'.repeat(20),
    'github-token': 'ghp_' + 'a'.repeat(24),
    'gitlab-token': 'glpat-' + 'a'.repeat(24),
    'google-api-key': 'AIza' + 'a'.repeat(32),
    'slack-token': 'xoxb-' + 'a'.repeat(16),
    'aws-access-key-id': 'AKIA' + 'A'.repeat(16),
    'npm-token': 'npm_' + 'a'.repeat(32),
    'huggingface-token': 'hf_' + 'a'.repeat(32),
    jwt: 'eyJ' + 'a'.repeat(8) + '.' + 'b'.repeat(8) + '.' + 'c'.repeat(8),
    'aws-session-key-id': 'ASIA' + 'A'.repeat(16),
    'bearer-token': 'Bearer ' + 'a'.repeat(20),
    'connection-url': 'proto://user:synthetic-password@localhost',
    'credential-assignment': 'password="synthetic-value-12345"',
  }
  const catalogIds = SECURITY_RULE_CATALOG.masks.map(rule => rule.id).filter(id => id !== 'structured-sensitive-field').sort()
  assert.deepEqual(Object.keys(samples).sort(), catalogIds)
  for (const [id, sample] of Object.entries(samples)) {
    assert.notEqual(maskCredentialText(sample), sample, `${id} should mask its own sample`)
    assert.equal(maskCredentialText(sample, { disabledMaskRuleIds: [id] }), sample, `${id} should be independently disableable`)
  }
})

test('overlapping mask rules remain active when only one is disabled', () => {
  const text = `password="${syntheticKey}"`
  assert.ok(!maskCredentialText(text, { disabledMaskRuleIds: ['openai-or-anthropic-key'] }).includes(syntheticKey))
  assert.equal(maskCredentialText(text, { disabledMaskRuleIds: ['openai-or-anthropic-key', 'credential-assignment'] }), text)
})

test('bounded custom prefix rules complete on long near-matches', () => {
  const script = `import { maskCredentialText } from ${JSON.stringify(new URL('../security.js', import.meta.url).href)}; const text = ('prefix_' + 'x'.repeat(120) + '!').repeat(7000); const rules = Array.from({ length: 32 }, () => ({ prefix: 'prefix_', minSuffix: 128 })); if (maskCredentialText(text, { customMaskPrefixes: rules }) !== text) process.exit(2)`
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: process.cwd(), encoding: 'utf8', timeout: 5000 })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
})

test('mask diagnostics expose rule IDs without revealing matched values', async () => {
  const post = createSecurityPostHandler(() => settings)
  const content = await post({}, { isError: false, content: [{ type: 'text', text: syntheticKey }] }, async () => ({ kind: 'accept' }))
  assert.equal(content.kind, 'accept')
  assert.ok(!JSON.stringify(content).includes(syntheticKey))
  assert.match(JSON.stringify(content), /openai-or-anthropic-key/)
  const numeric = await post({}, { isError: false, value: { password: 1234 }, content: [] }, async () => ({ kind: 'accept' }))
  assert.equal(numeric.kind, 'block')
  assert.match(JSON.stringify(numeric), /structured-sensitive-field/)
  assert.ok(!JSON.stringify(numeric).includes('1234'))
})

test('name exception paths reject device, root, wildcard and dot-segment forms', () => {
  for (const path of ['/tmp/../other', '/tmp/./other', '/tmp/*', '/', 'relative']) assert.equal(validNameException(path, 'posix'), false, path)
  assert.equal(validNameException('/tmp/example', 'posix'), true)
  for (const path of ['C:\\', 'C:\\tmp\\..\\other', 'C:\\tmp\\*', '\\\\.\\pipe\\example', '\\\\?\\C:\\tmp', '\\\\server\\share']) assert.equal(validNameException(path, 'win32'), false, path)
  assert.equal(validNameException('C:\\tmp\\example', 'win32'), true)
  assert.equal(validNameException('\\\\server\\share\\example', 'win32'), true)
})

test('invalid security rule configurations fail closed', async () => {
  const invalid = [
    { disabledNameRuleIds: ['bad id'] }, { extraNameRules: ['**secret*'] }, { extraNameRules: ['*'] },
    { extraDirSegments: ['../secret'] }, { nameAllowPaths: [parse(process.cwd()).root] },
    { customMaskPrefixes: [{ prefix: 'bad.*', minSuffix: 6 }] }, { customMaskPrefixes: [{ prefix: 'demo_', minSuffix: 2 }] },
    { disabledMaskRuleIds: 'not-an-array' }, { disabledNameRuleIds: ['unknown-rule'] },
    { disabledNameRuleIds: ['github-token'] }, { disabledMaskRuleIds: ['npmrc'] },
  ]
  for (const addition of invalid) {
    const config = { ...settings, ...addition }
    assert.throws(() => validateSecurityConfig(config))
    assert.match(createSecurityGuard(() => config)({ name: 'read', arguments: { file_path: 'normal.txt' } }), /配置或路径检查失败/)
    const decision = await createSecurityPostHandler(() => config)({}, { isError: false, value: 'safe', content: [] }, async () => ({ kind: 'accept' }))
    assert.equal(decision.kind, 'block')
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
  const oversizedKey = { isError: false, value: { ['a'.repeat(1_000_001)]: 'safe' }, content: [] }
  assert.equal((await post({}, oversizedKey, async () => ({ kind: 'accept' }))).kind, 'block')
})
