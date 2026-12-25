import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { SECURITY_RULE_CATALOG } from '../security.js'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')

function fixture({ sessionAvailable = true, value = { writableRoots: [], workspaceRoots: [] }, hostHome = '/home/user' } = {}) {
  const slots = new Map(), mutations = [], state = [], pendingSession = []
  let cursor = 0, currentHostHome = hostHome, schemaHostHome = hostHome, descriptorRevision
  const React = {
    Fragment: Symbol('fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const index = cursor++
      if (!(index in state)) state[index] = initial
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value }]
    },
    useRef(initial) {
      const index = cursor++
      if (!(index in state)) state[index] = { current: initial }
      return state[index]
    },
    useEffect: callback => { callback() },
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  const snapshot = { status: 'ready', writable: true, revision: 'test-revision', value }
  const form = { subscribe() {}, getSnapshot: () => snapshot, mutate: async (...args) => { mutations.push(args); return true } }
  const hostStyle = () => typeof schemaHostHome !== 'string' ? undefined : /^[a-z]:[\\/]/i.test(schemaHostHome) ? 'win32' : schemaHostHome.startsWith('/') ? 'posix' : undefined
  let descriptorValue
  const describe = { subscribe() {}, getSnapshot: () => ({ view: { namespaces: [{ ns: 'writable-directories', revision: descriptorRevision ?? snapshot.revision, value: descriptorValue ?? snapshot.value, schema: { uid: 1, refs: { 1: { dict: { hiddenPaths: 2, disabledNameRuleIds: 3 } }, 2: { meta: { description: hostStyle() ? `Host path style: ${hostStyle()}` : '' } }, 3: { meta: { description: JSON.stringify({ version: 1, ...SECURITY_RULE_CATALOG }) } } } } }] } }) }
  const locale = { register() { return () => {} }, bind: () => key => key, subscribe() {}, getSnapshot: () => 'zh' }
  const scope = {
    locale,
    configForms: { get: () => form, describe: () => describe },
    effect: callback => callback(),
    inject: (names, callback) => { if (names.includes('uiSession') && !sessionAvailable) pendingSession.push(callback); else callback(scope) },
    slots: { inject: (_name, callback) => callback(), register: (options, component) => { slots.set(options.name, component); return () => {} } },
    get: name => name === 'remote' ? { $host: { home: currentHostHome } } : undefined,
  }
  const window = { __ModuleLoader__: { load: descriptor => descriptor.factory(name => { assert.equal(name, 'react'); return React }).apply(scope) } }
  const document = { activeElement: null }
  new vm.Script(source).runInNewContext({ window, document })
  const render = (component, props) => { cursor = 0; return component(props) }
  return { slots, mutations, render, snapshot, document, setHostHome: value => { currentHostHome = value; schemaHostHome = value }, setRemoteHome: value => { currentHostHome = value }, setDescriptorRevision: value => { descriptorRevision = value }, setDescriptorValue: value => { descriptorValue = value }, activateSession: () => { sessionAvailable = true; for (const callback of pendingSession.splice(0)) callback(scope) } }
}

function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object') return []
  return [node, ...elements(node.children)]
}
function button(tree, label) {
  const found = elements(tree).find(node => node.type === 'button' && node.children.includes(label))
  assert.ok(found, `button ${label} exists`)
  return found
}

test('settings use accessible tabs with controls in their requested sections', () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: [{ workspace: '/workspace', roots: ['/extra'] }] } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const all = elements(tree), tabs = all.filter(node => node.props?.role === 'tab')
  assert.equal(tabs.length, 3)
  assert.deepEqual(tabs.map(node => node.props['aria-selected']), [true, false, false])
  const getPanel = name => elements(tree).find(node => node.props?.role === 'tabpanel' && node.props.id === `writable-panel-${name}`)
  const writable = getPanel('writable'), hidden = getPanel('hidden'), rules = getPanel('rules')
  assert.equal(writable.props.hidden, false); assert.equal(hidden.props.hidden, true); assert.equal(rules.props.hidden, true)
  assert.ok(elements(writable).some(node => node.type === 'textarea' && node.props['aria-label'] === 'label'))
  assert.ok(elements(writable).some(node => node.type === 'label' && elements(node).some(child => child.children.includes('windowsShell'))))
  assert.ok(elements(hidden).some(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel'))
  assert.ok(elements(rules).some(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc'))
  assert.ok(!all.some(node => node.type === 'button' && String(node.props['aria-label']).startsWith('removeWorkspace:')))
  assert.ok(!all.some(node => node.children.includes('workspaceHelp') || node.children.includes('subtitle') || node.children.includes('title')))
  tabs[1].props.onClick()
  tree = f.render(Page)
  assert.equal(getPanel('hidden').props.hidden, false)
  assert.equal(getPanel('writable').props.hidden, true)
  let focused = false, prevented = false
  const hiddenTab = elements(tree).find(node => node.props?.role === 'tab' && node.props.id === 'writable-tab-hidden')
  hiddenTab.props.onKeyDown({ key: 'ArrowRight', preventDefault: () => { prevented = true }, currentTarget: { parentElement: { querySelector: () => ({ focus: () => { focused = true } }) } } })
  tree = f.render(Page)
  assert.equal(getPanel('rules').props.hidden, false)
  assert.ok(focused && prevented)
})

test('tab switching preserves drafts and saves all dirty sections atomically', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.onChange({ target: { value: '/data/shared' } })
  tree = f.render(Page)
  elements(tree).find(node => node.props?.role === 'tab' && node.props.id === 'writable-tab-hidden').props.onClick()
  tree = f.render(Page)
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.onChange({ target: { value: '/private' } })
  tree = f.render(Page)
  elements(tree).find(node => node.props?.role === 'tab' && node.props.id === 'writable-tab-rules').props.onClick()
  tree = f.render(Page)
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc').props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  elements(tree).find(node => node.props?.role === 'tab' && node.props.id === 'writable-tab-writable').props.onClick()
  tree = f.render(Page)
  assert.equal(elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.value, '/data/shared')
  assert.equal(elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.value, '/private')
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.type === 'li' && node.children[0].includes('policyUpdated writable')))
  assert.ok(elements(tree).some(node => node.type === 'li' && node.children[0].includes('policyUpdated hidden')))
  await button(tree, 'confirmPolicySave').props.onClick()
  const changes = f.mutations[0][0]
  assert.deepEqual(JSON.parse(JSON.stringify(changes.map(change => change.path[0]).sort())), ['disabledNameRuleIds', 'hiddenPaths', 'writableRoots'])
  assert.ok(!changes.some(change => change.path[0] === 'workspaceRoots'))
})

test('Windows shell option remains in global tab and requires confirmation', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const globalPanel = elements(tree).find(node => node.props?.role === 'tabpanel' && node.props.id === 'writable-panel-writable')
  const option = elements(globalPanel).find(node => node.type === 'label' && elements(node).some(child => child.children.includes('windowsShell')))
  const checkbox = elements(option).find(node => node.type === 'input')
  checkbox.props.onChange({ target: { checked: true } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.type === 'li' && node.children.includes('windowsShellHelp')))
  await button(tree, 'confirmPolicySave').props.onClick()
  const changes = f.mutations[0][0]
  assert.equal(changes.find(change => change.path[0] === 'windowsShellExperimental').value, true)
  assert.ok(!changes.some(change => change.path[0] === 'workspaceRoots'))
})

test('tab changes keep confirmation until the draft changes', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc').props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  elements(tree).find(node => node.props?.role === 'tab' && node.props.id === 'writable-tab-hidden').props.onClick()
  tree = f.render(Page)
  assert.ok(button(tree, 'confirmPolicySave'))
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.onChange({ target: { value: '/private' } })
  tree = f.render(Page)
  assert.equal(elements(tree).some(node => node.type === 'button' && node.children.includes('confirmPolicySave')), false)
  assert.equal(f.mutations.length, 0)
})

test('rule catalog is visible and a disabled rule requires explicit confirmation', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const toggle = elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc')
  assert.ok(toggle)
  assert.equal(toggle.props.checked, true)
  toggle.props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'alert' && elements(node).some(child => child.children.includes('policyConfirm'))))
  await button(tree, 'confirmPolicySave').props.onClick()
  const change = f.mutations[0][0].find(item => item.path[0] === 'disabledNameRuleIds')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), ['npmrc'])
  assert.ok(!f.mutations[0][0].some(item => item.path[0] === 'disabledMaskRuleIds'))
})

test('rule confirmation expires when another rule is changed', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc').props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  assert.ok(button(tree, 'confirmPolicySave'))
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: env-file').props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  assert.equal(elements(tree).some(node => node.type === 'button' && node.children.includes('confirmPolicySave')), false)
  assert.equal(f.mutations.length, 0)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  await button(tree, 'confirmPolicySave').props.onClick()
  const change = f.mutations[0][0].find(item => item.path[0] === 'disabledNameRuleIds')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), ['npmrc', 'env-file'])
})

test('rule confirmation rejects a concurrent revision change', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc').props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  const confirm = button(tree, 'confirmPolicySave')
  f.snapshot.revision = 'new-revision'
  await confirm.props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('conflict')))
})

test('mask format and path exceptions are separately editable with confirmation', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const mask = elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: structured-sensitive-field')
  assert.ok(mask)
  mask.props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  const exception = elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'allowPaths')
  exception.props.onChange({ target: { value: '/workspace/example' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  await button(tree, 'confirmPolicySave').props.onClick()
  const changes = f.mutations[0][0]
  assert.deepEqual(JSON.parse(JSON.stringify(changes.find(item => item.path[0] === 'disabledMaskRuleIds').value)), ['structured-sensitive-field'])
  assert.deepEqual(JSON.parse(JSON.stringify(changes.find(item => item.path[0] === 'nameAllowPaths').value)), ['/workspace/example'])
  assert.ok(!changes.some(item => item.path[0] === 'hiddenPaths'))
})

test('path exceptions reject glob syntax and filesystem roots before save', async () => {
  for (const [hostHome, invalid] of [['/home/user', '/tmp/private*'], ['/home/user', '/tmp/private?'], ['/home/user', '/tmp/[private]'], ['/home/user', '/tmp/{private}'], ['C:\\Users\\user', 'C:\\temp\\..'], ['C:\\Users\\user', 'C:\\temp\\file*']]) {
    const f = fixture({ hostHome }), Page = f.slots.get('settings.section')
    f.render(Page)
    let tree = f.render(Page)
    elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'allowPaths').props.onChange({ target: { value: invalid } })
    tree = f.render(Page)
    await button(tree, 'save').props.onClick()
    assert.equal(f.mutations.length, 0, invalid)
    tree = f.render(Page)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('invalidRule')), invalid)
  }
})

test('default exception confirmation distinguishes allowing and restoring checks', async () => {
  for (const [initial, checked, expected] of [[[], false, 'policyAllowDisabled'], [['allow:.env.example'], true, 'policyAllowEnabled']]) {
    const f = fixture({ value: { writableRoots: [], workspaceRoots: [], disabledNameRuleIds: initial } }), Page = f.slots.get('settings.section')
    f.render(Page)
    let tree = f.render(Page)
    const toggle = elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: allow:.env.example')
    assert.ok(toggle)
    toggle.props.onChange({ target: { checked } })
    tree = f.render(Page)
    await button(tree, 'save').props.onClick()
    tree = f.render(Page)
    assert.ok(elements(tree).some(node => node.type === 'li' && typeof node.children[0] === 'string' && node.children[0].includes(expected)))
    assert.equal(f.mutations.length, 0)
  }
})

test('custom masking prefix is validated and saved only after confirmation', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const field = elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'maskPrefixes')
  assert.ok(field)
  field.props.onChange({ target: { value: 'demo_:2' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('invalidRule')))
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'maskPrefixes').props.onChange({ target: { value: 'demo_:6' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  await button(tree, 'confirmPolicySave').props.onClick()
  const change = f.mutations[0][0].find(item => item.path[0] === 'customMaskPrefixes')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), [{ prefix: 'demo_', minSuffix: 6 }])
})

test('editing invalid saved rule data warns before replacing it', async () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: [], extraNameRules: ['', 'private*'] } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'alert' && node.children.some(child => typeof child === 'string' && child.includes('invalidStoredRules'))))
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'extraNames').props.onChange({ target: { value: 'safe*' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.type === 'li' && typeof node.children[0] === 'string' && node.children[0].includes('invalidStoredRules')))
  await button(tree, 'confirmPolicySave').props.onClick()
  const value = f.mutations[0][0].find(item => item.path[0] === 'extraNameRules').value
  assert.deepEqual(JSON.parse(JSON.stringify(value)), ['safe*'])
})

test('unknown disabled rules remain visible and can be explicitly removed', async () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: [], disabledNameRuleIds: ['future-rule'] } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const remove = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeUnknown: future-rule')
  assert.ok(remove)
  remove.props.onClick()
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  await button(tree, 'confirmPolicySave').props.onClick()
  const change = f.mutations[0][0].find(item => item.path[0] === 'disabledNameRuleIds')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), [])
})

test('unrelated saves do not rewrite invalid saved protection switches', async () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: [], maskSecrets: 'invalid' } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'alert' && node.children.some(child => typeof child === 'string' && child.includes('invalidStoredOptions'))))
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.onChange({ target: { value: '/tmp/writable' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  const changes = f.mutations[0][0]
  assert.ok(changes.some(item => item.path[0] === 'writableRoots'))
  assert.ok(!changes.some(item => ['protectSensitiveNames', 'maskSecrets', 'windowsShellExperimental'].includes(item.path[0])))
})

test('repairing an invalid switch requires explicit confirmation', async () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: [], maskSecrets: 'invalid' } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const option = elements(tree).find(node => node.type === 'label' && elements(node).some(child => child.children?.includes('maskSecrets')))
  const checkbox = elements(option).find(node => node.type === 'input' && node.props.type === 'checkbox')
  assert.ok(checkbox)
  checkbox.props.onChange({ target: { checked: false } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.type === 'li' && typeof node.children[0] === 'string' && node.children[0].includes('invalidStoredOptions')))
  await button(tree, 'confirmPolicySave').props.onClick()
  assert.equal(f.mutations[0][0].find(item => item.path[0] === 'maskSecrets').value, false)
})

test('read-only settings disable path and policy editors', () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.snapshot.writable = false
  f.render(Page)
  const tree = f.render(Page)
  for (const label of ['label', 'hiddenLabel', 'extraNames', 'extraDirs', 'allowPaths', 'maskPrefixes']) {
    const field = elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === label)
    assert.ok(field, label)
    assert.equal(field.props.disabled, true, label)
  }
  const toggle = elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'ruleToggle: npmrc')
  assert.equal(toggle.props.disabled, true)
})

test('workspace action waits for the session UI service', () => {
  const f = fixture({ sessionAvailable: false })
  assert.ok(f.slots.has('settings.section'))
  assert.equal(f.slots.has('sidebar.footer.action'), false)
  f.activateSession()
  assert.ok(f.slots.has('sidebar.footer.action'))
})

for (const invalid of ['/tmp/..', 'C:\\temp\\..', '\\\\server\\share\\tmp\\..']) {
  test(`settings UI refuses a path normalizing to root: ${invalid}`, async () => {
    const f = fixture({ hostHome: invalid.startsWith('/') ? '/home/user' : 'C:\\Users\\user' }), Page = f.slots.get('settings.section')
    assert.ok(Page)
    let tree = f.render(Page)
    const field = elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label')
    assert.ok(field)
    field.props.onChange({ target: { value: invalid } })
    tree = f.render(Page)
    const save = button(tree, 'save')
    assert.equal(save.props.disabled, false)
    await save.props.onClick()
    assert.equal(f.mutations.length, 0)
    tree = f.render(Page)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('invalid')))
  })

  test(`workspace UI refuses a path normalizing to root: ${invalid}`, () => {
    const windows = !invalid.startsWith('/')
    const f = fixture({ hostHome: windows ? 'C:\\Users\\user' : '/home/user' }), WorkspaceFolders = f.slots.get('sidebar.footer.action')
    assert.ok(WorkspaceFolders)
    const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: windows ? 'C:\\workspace' : '/workspace', retainedBy: { mainView: 1 } } } }) }
    let tree = f.render(WorkspaceFolders, props)
    const trigger = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction')
    assert.ok(trigger)
    trigger.props.onClick()
    tree = f.render(WorkspaceFolders, props)
    button(tree, 'manualAdd').props.onClick()
    tree = f.render(WorkspaceFolders, props)
    const input = elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'pathPlaceholder')
    assert.ok(input)
    input.props.onChange({ target: { value: invalid } })
    tree = f.render(WorkspaceFolders, props)
    button(tree, 'confirmAdd').props.onClick()
    assert.equal(f.mutations.length, 0)
    tree = f.render(WorkspaceFolders, props)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('invalid')))
  })
}

test('Windows network workspaces are visible but cannot gain workspace-scoped roots', () => {
  const f = fixture({ hostHome: 'C:\\Users\\user', value: { writableRoots: [], workspaceRoots: [{ workspace: '\\\\server\\share\\work', roots: ['D:\\shared'] }] } })
  const WorkspaceFolders = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: '//server/share/work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(WorkspaceFolders, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(WorkspaceFolders, props)
  assert.equal(button(tree, 'manualAdd').props.disabled, true)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('unsupportedWorkspace')))
  assert.ok(elements(tree).some(node => node.children.includes('D:\\shared')), 'forward and backslash UNC aliases display the existing row')
  assert.equal(f.mutations.length, 0)
})

test('workspace UI saves a valid root for the active session only', () => {
  const f = fixture(), WorkspaceFolders = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: '/workspace', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(WorkspaceFolders, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(WorkspaceFolders, props)
  button(tree, 'manualAdd').props.onClick()
  tree = f.render(WorkspaceFolders, props)
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'pathPlaceholder').props.onChange({ target: { value: '/data/shared' } })
  tree = f.render(WorkspaceFolders, props)
  button(tree, 'confirmAdd').props.onClick()
  assert.equal(f.mutations.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(f.mutations[0][0][0].value)), [{ workspace: '/workspace', roots: ['/data/shared'] }])
})

test('workspace UI will not save an open dialog after session switches', () => {
  const f = fixture(), WorkspaceFolders = f.slots.get('sidebar.footer.action')
  let current = { id: 's', cwd: '/workspace', retainedBy: { mainView: 1 } }
  const props = { wide: true, useSessions: selector => selector({ byId: { [current.id]: current } }) }
  let tree = f.render(WorkspaceFolders, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(WorkspaceFolders, props)
  button(tree, 'manualAdd').props.onClick()
  tree = f.render(WorkspaceFolders, props)
  elements(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'pathPlaceholder').props.onChange({ target: { value: '/data/shared' } })
  current = { id: 'other', cwd: '/another-workspace', retainedBy: { mainView: 1 } }
  tree = f.render(WorkspaceFolders, props)
  assert.equal(button(tree, 'confirmAdd').props.disabled, true)
  button(tree, 'confirmAdd').props.onClick()
  assert.equal(f.mutations.length, 0)
})

test('sidebar removes only the selected conflicting workspace after confirmation', async () => {
  const value = { writableRoots: [], hiddenPaths: ['/private', ' '], workspaceRoots: [{ workspace: 'C:\\work', roots: ['D:\\one'] }, { workspace: 'C:\\junction', roots: ['D:\\two'] }] }
  const f = fixture({ value, hostHome: 'C:\\Users\\user' }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: 'C:\\work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  const remove = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: C:\\junction')
  assert.ok(remove, 'legacy alias is visible for explicit removal')
  remove.props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Sidebar, props)
  const warning = elements(tree).find(node => node.props?.role === 'alert')
  assert.ok(elements(warning).some(node => node.children.includes('confirmRemoveWorkspaceHelp')))
  assert.ok(elements(warning).some(node => node.children.includes('remainingWorkspaces')))
  assert.ok(elements(warning).some(node => node.children.includes('C:\\work')))
  assert.ok(elements(warning).some(node => node.children.includes('D:\\one')))
  await button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.equal(f.mutations.length, 1)
  const change = f.mutations[0][0].find(item => item.path[0] === 'workspaceRoots')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), [{ workspace: 'C:\\work', roots: ['D:\\one'] }])
  assert.ok(!f.mutations[0][0].some(item => item.path[0] === 'hiddenPaths'))
  assert.equal(f.mutations[0][1], 'test-revision')
})

test('sidebar workspace removal is rejected when settings revision changes', async () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: 'C:\\work', roots: ['D:\\one'] }, { workspace: 'C:\\junction', roots: ['D:\\two'] }] }
  const f = fixture({ value, hostHome: 'C:\\Users\\user' }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: 'C:\\work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: C:\\junction').props.onClick()
  f.snapshot.revision = 'new-revision'
  tree = f.render(Sidebar, props)
  await button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Sidebar, props)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('conflict')))
})

test('duplicate workspace cleanup always confirms remaining grants', () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: 'C:\\work', roots: ['D:\\one'] }, { workspace: 'c:\\WORK', roots: ['D:\\two'] }, { workspace: 'C:\\alias', roots: ['D:\\three'] }] }
  const f = fixture({ value, hostHome: 'C:\\Users\\user' }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: 'C:\\work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  assert.equal(button(tree, 'manualAdd').props.disabled, true)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('duplicateWorkspace')))
  assert.ok(!elements(tree).some(node => node.type === 'button' && node.children.includes('clearConflicts')))
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: C:\\work').props.onClick()
  tree = f.render(Sidebar, props)
  assert.equal(f.mutations.length, 0)
  const warning = elements(tree).find(node => node.props?.role === 'alert')
  assert.ok(elements(warning).some(node => node.children.includes('confirmRemoveWorkspaceHelp')))
  assert.ok(elements(warning).some(node => node.children.includes('D:\\two')))
  assert.ok(elements(warning).some(node => node.children.includes('D:\\three')))
  button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(f.mutations[0][0][0].value)), value.workspaceRoots.slice(1))
})

test('removing a final workspace root uses alias-aware confirmation', () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: '/work', roots: ['/one'] }, { workspace: '/alias', roots: ['/two'] }] }
  const f = fixture({ value }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: '/work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  button(tree, 'remove').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Sidebar, props)
  const warning = elements(tree).find(node => node.props?.role === 'alert')
  const details = elements(tree).find(node => node.type === 'details' && node.props.className === 'wd-workspaces')
  assert.ok(!elements(details).includes(warning), 'confirmation is visible even when the list is collapsed')
  assert.equal(warning.props.tabIndex, -1)
  assert.ok(elements(warning).some(node => node.children.includes('/alias')))
  assert.ok(elements(warning).some(node => node.children.includes('/two')))
  button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(f.mutations[0][0][0].value)), [value.workspaceRoots[1]])
})

test('sidebar does not overwrite a malformed workspace list', () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: 'invalid' } }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: '/work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  assert.equal(button(tree, 'manualAdd').props.disabled, true)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('invalidWorkspaceConfig')))
  assert.equal(f.mutations.length, 0)
})

test('sidebar can clean saved entries without an active session', () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: '/old', roots: ['/old-extra'] }] }
  const f = fixture({ value }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: {} }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  assert.ok(elements(tree).some(node => node.children.includes('noSession')))
  const remove = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: /old')
  assert.equal(remove.props.disabled, false)
  remove.props.onClick()
  tree = f.render(Sidebar, props)
  button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(f.mutations[0][0][0].value)), [])
})

test('no-session cleanup is invalidated when a session becomes active', () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: '/old', roots: ['/old-extra'] }] }
  const f = fixture({ value }), Sidebar = f.slots.get('sidebar.footer.action')
  let active = {}
  const props = { wide: true, useSessions: selector => selector({ byId: active }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: /old').props.onClick()
  active = { s: { id: 's', cwd: '/workspace', retainedBy: { mainView: 1 } } }
  tree = f.render(Sidebar, props)
  assert.equal(button(tree, 'confirmRemoveWorkspace').props.disabled, true)
  button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.equal(f.mutations.length, 0)
})

test('sidebar focus trap includes visible summary and ignores collapsed controls', () => {
  const f = fixture(), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: {} }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  const dialogNode = elements(tree).find(node => node.props?.role === 'dialog')
  let focused = '', selector = '', prevented = false
  const first = { getClientRects: () => [1], focus: () => { focused = 'first' } }
  const summary = { getClientRects: () => [1], focus: () => { focused = 'summary' } }
  const collapsed = { getClientRects: () => [], focus: () => { focused = 'collapsed' } }
  const dialog = { querySelectorAll: value => { selector = value; return [first, summary, collapsed] }, contains: () => true, focus() {} }
  dialogNode.props.ref.current = dialog
  f.document.activeElement = summary
  dialogNode.props.onKeyDown({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented = true } })
  assert.ok(selector.includes('summary'))
  assert.ok(prevented)
  assert.equal(focused, 'first')
})

test('sidebar cleanup remains available for an unsupported network workspace', () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: '\\\\server\\share\\work', roots: ['D:\\shared'] }, { workspace: 'C:\\alias', roots: ['D:\\old'] }] }
  const f = fixture({ value, hostHome: 'C:\\Users\\user' }), Sidebar = f.slots.get('sidebar.footer.action')
  const props = { wide: true, useSessions: selector => selector({ byId: { s: { id: 's', cwd: '\\\\server\\share\\work', retainedBy: { mainView: 1 } } } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  assert.equal(button(tree, 'manualAdd').props.disabled, true)
  const remove = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: C:\\alias')
  assert.equal(remove.props.disabled, false)
  remove.props.onClick()
  tree = f.render(Sidebar, props)
  button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(f.mutations[0][0][0].value)), [value.workspaceRoots[0]])
})

test('sidebar cleanup rejects a changed session and stale descriptor', () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: '/workspace', roots: ['/extra'] }, { workspace: '/old', roots: ['/old-extra'] }] }
  const f = fixture({ value }), Sidebar = f.slots.get('sidebar.footer.action')
  let current = { id: 's', cwd: '/workspace', retainedBy: { mainView: 1 } }
  const props = { wide: true, useSessions: selector => selector({ byId: { [current.id]: current } }) }
  let tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'folderAction').props.onClick()
  tree = f.render(Sidebar, props)
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: /old').props.onClick()
  current = { id: 'other', cwd: '/other', retainedBy: { mainView: 1 } }
  tree = f.render(Sidebar, props)
  assert.equal(button(tree, 'confirmRemoveWorkspace').props.disabled, true)
  button(tree, 'confirmRemoveWorkspace').props.onClick()
  assert.equal(f.mutations.length, 0)
  current = { id: 's', cwd: '/workspace', retainedBy: { mainView: 1 } }
  tree = f.render(Sidebar, props)
  f.setDescriptorRevision('stale')
  elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: /old').props.onClick()
  tree = f.render(Sidebar, props)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('conflict')))
  assert.equal(f.mutations.length, 0)
})

test('hidden path validation switches to the relevant tab', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.onChange({ target: { value: 'relative' } })
  tree = f.render(Page)
  assert.equal(elements(tree).find(node => node.props?.id === 'writable-panel-writable').props.hidden, false)
  await button(tree, 'save').props.onClick()
  tree = f.render(Page)
  assert.equal(elements(tree).find(node => node.props?.id === 'writable-panel-hidden').props.hidden, false)
  assert.equal(f.mutations.length, 0)
})

async function changeHidden(f, path) {
  const Page = f.slots.get('settings.section')
  let tree = f.render(Page)
  const field = elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel')
  assert.ok(field)
  field.props.onChange({ target: { value: path } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  return f.render(Page)
}

test('host schema determines path style independently of the home directory spelling', async () => {
  const f = fixture({ hostHome: '/home/user' })
  f.setRemoteHome('C:\\Users\\unusual')
  await changeHidden(f, '/private')
  assert.equal(f.mutations.length, 1)
  const change = f.mutations[0][0].find(item => item.path[0] === 'hiddenPaths')
  assert.equal(change.value[0], '/private')
})

test('a stale host schema cannot authorize a nonempty hidden path', async () => {
  const f = fixture({ hostHome: '/home/user' })
  f.setDescriptorRevision('stale-revision')
  const tree = await changeHidden(f, '/private')
  assert.equal(f.mutations.length, 0)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('conflict')))
})

test('stale decoded form values cannot overwrite a different descriptor value', async () => {
  const f = fixture({ value: { writableRoots: [], workspaceRoots: [], hiddenPaths: ['/private'] } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  f.setDescriptorValue({ writableRoots: [], workspaceRoots: [], hiddenPaths: [null] })
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.onChange({ target: { value: '' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('conflict')))
})

test('hidden path input is validated against the host rather than browser platform', async () => {
  for (const [home, path] of [['/home/user', 'C:\\private'], ['C:\\Users\\user', '/private']]) {
    const f = fixture({ hostHome: home })
    const tree = await changeHidden(f, path)
    assert.equal(f.mutations.length, 0)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('invalid')))
  }
})

test('invalid saved hidden entries require explicit replacement confirmation', async () => {
  for (const invalid of [' ', '', '/old\n/split', '/bad\0name', '/bad?name', 'relative']) {
    const f = fixture({ value: { writableRoots: [], workspaceRoots: [], hiddenPaths: ['/private', invalid] } }), Page = f.slots.get('settings.section')
    f.render(Page)
    let tree = f.render(Page)
    assert.ok(button(tree, 'confirmHiddenReplacement'), 'invalid legacy entry must be visible as requiring confirmation')
    const field = elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel')
    field.props.onChange({ target: { value: '/private\n/other' } })
    tree = f.render(Page)
    await button(tree, 'save').props.onClick()
    assert.equal(f.mutations.length, 0, 'editing cannot silently replace invalid legacy entries')
    tree = f.render(Page)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('hiddenRepairRequired')))
    button(tree, 'confirmHiddenReplacement').props.onClick()
    tree = f.render(Page)
    await button(tree, 'save').props.onClick()
    const change = f.mutations[0][0].find(item => item.path[0] === 'hiddenPaths')
    assert.deepEqual(JSON.parse(JSON.stringify(change.value)), ['/private', '/other'])
  }
})

test('hidden replacement confirmation is invalidated by draft, host or revision changes', async () => {
  for (const change of ['draft', 'host', 'revision']) {
    const f = fixture({ hostHome: null, value: { writableRoots: [], workspaceRoots: [], hiddenPaths: ['/private'] } }), Page = f.slots.get('settings.section')
    f.render(Page)
    let tree = f.render(Page)
    elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.onChange({ target: { value: '' } })
    tree = f.render(Page)
    button(tree, 'confirmHiddenReplacement').props.onClick()
    tree = f.render(Page)
    if (change === 'draft') {
      elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'hiddenLabel').props.onChange({ target: { value: '/other' } })
      tree = f.render(Page)
    } else if (change === 'host') f.setHostHome('C:\\Users\\user')
    else f.snapshot.revision = 'new-revision'
    await button(tree, 'save').props.onClick()
    assert.equal(f.mutations.length, 0, change)
    tree = f.render(Page)
    const expected = change === 'revision' ? 'conflict' : 'hiddenRepairRequired'
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes(expected)), change)
  }
})

test('hidden paths allow host filesystem roots and reject unknown host formats', async () => {
  for (const [home, path] of [['/home/user', '/'], ['C:\\Users\\user', 'C:\\'], ['C:\\Users\\user', '\\\\server\\share']]) {
    const f = fixture({ hostHome: home })
    await changeHidden(f, path)
    const change = f.mutations[0][0].find(item => item.path[0] === 'hiddenPaths')
    assert.equal(change.value[0], path)
  }
  const unknown = fixture({ hostHome: null })
  const tree = await changeHidden(unknown, '/private')
  assert.equal(unknown.mutations.length, 0)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('hostUnknown')))
})

test('clearing existing hidden paths with unknown host requires explicit confirmation', async () => {
  for (const original of ['/', 'C:\\private']) {
    const f = fixture({ hostHome: null, value: { writableRoots: [], workspaceRoots: [], hiddenPaths: [original] } }), Page = f.slots.get('settings.section')
    f.render(Page)
    let tree = await changeHidden(f, '')
    assert.equal(f.mutations.length, 0)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('hiddenRepairRequired')))
    button(tree, 'confirmHiddenReplacement').props.onClick()
    tree = f.render(Page)
    await button(tree, 'save').props.onClick()
    const change = f.mutations[0][0].find(item => item.path[0] === 'hiddenPaths')
    assert.deepEqual(JSON.parse(JSON.stringify(change.value)), [])
  }
})

test('unchanged hidden paths do not block unrelated settings changes', async () => {
  const f = fixture({ hostHome: '/home/user', value: { writableRoots: [], workspaceRoots: [], hiddenPaths: ['/'] } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.onChange({ target: { value: '/tmp/shared' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 1)
  assert.ok(!f.mutations[0][0].some(change => change.path[0] === 'hiddenPaths'))
})

test('global roots use the host path format and require known host information', async () => {
  for (const [home, path, error] of [['/home/user', 'C:\\private', 'invalid'], ['C:\\Users\\user', '/private', 'invalid'], ['C:\\Users\\user', '//server/share/data', 'invalid'], [null, '/private', 'hostUnknown']]) {
    const f = fixture({ hostHome: home }), Page = f.slots.get('settings.section')
    let tree = f.render(Page)
    elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.onChange({ target: { value: path } })
    tree = f.render(Page)
    await button(tree, 'save').props.onClick()
    assert.equal(f.mutations.length, 0)
    tree = f.render(Page)
    assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes(error)))
  }
})

test('clearing global roots works when host information is unavailable', async () => {
  const f = fixture({ hostHome: null, value: { writableRoots: ['/old'], workspaceRoots: [] } }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.onChange({ target: { value: '' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  const change = f.mutations[0][0].find(item => item.path[0] === 'writableRoots')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), [])
})

test('settings UI still saves a valid writable directory', async () => {
  const f = fixture(), Page = f.slots.get('settings.section')
  let tree = f.render(Page)
  elements(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'label').props.onChange({ target: { value: '/tmp/shared' } })
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 1)
  assert.equal(f.mutations[0][0].find(change => change.path[0] === 'writableRoots').value[0], '/tmp/shared')
  assert.ok(!f.mutations[0][0].some(change => change.path[0] === 'workspaceRoots'), 'global-only changes must not overwrite workspace entries')
})
