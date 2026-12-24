import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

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
  const describe = { subscribe() {}, getSnapshot: () => ({ view: { namespaces: [{ ns: 'writable-directories', revision: descriptorRevision ?? snapshot.revision, value: descriptorValue ?? snapshot.value, schema: { uid: 1, refs: { 1: { dict: { hiddenPaths: 2 } }, 2: { meta: { description: hostStyle() ? `Host path style: ${hostStyle()}` : '' } } } } }] } }) }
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
  new vm.Script(source).runInNewContext({ window })
  const render = (component, props) => { cursor = 0; return component(props) }
  return { slots, mutations, render, snapshot, setHostHome: value => { currentHostHome = value; schemaHostHome = value }, setRemoteHome: value => { currentHostHome = value }, setDescriptorRevision: value => { descriptorRevision = value }, setDescriptorValue: value => { descriptorValue = value }, activateSession: () => { sessionAvailable = true; for (const callback of pendingSession.splice(0)) callback(scope) } }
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

test('settings list removes only the selected conflicting workspace on save', async () => {
  const value = { writableRoots: [], hiddenPaths: ['/private', ' '], workspaceRoots: [{ workspace: 'C:\\work', roots: ['D:\\one'] }, { workspace: 'C:\\junction', roots: ['D:\\two'] }] }
  const f = fixture({ value }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const remove = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: C:\\junction')
  assert.ok(remove, 'legacy alias is visible for explicit removal')
  remove.props.onClick()
  tree = f.render(Page)
  assert.equal(button(tree, 'save').props.disabled, false)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 1)
  const change = f.mutations[0][0].find(item => item.path[0] === 'workspaceRoots')
  assert.deepEqual(JSON.parse(JSON.stringify(change.value)), [{ workspace: 'C:\\work', roots: ['D:\\one'] }])
  assert.ok(!f.mutations[0][0].some(item => item.path[0] === 'hiddenPaths'), 'unrelated changes must preserve invalid hidden entries')
  assert.equal(f.mutations[0][1], 'test-revision')
})

test('workspace removal is rejected when settings revision changes', async () => {
  const value = { writableRoots: [], workspaceRoots: [{ workspace: 'C:\\work', roots: ['D:\\one'] }, { workspace: 'C:\\junction', roots: ['D:\\two'] }] }
  const f = fixture({ value }), Page = f.slots.get('settings.section')
  f.render(Page)
  let tree = f.render(Page)
  const remove = elements(tree).find(node => node.type === 'button' && node.props['aria-label'] === 'removeWorkspace: C:\\junction')
  assert.ok(remove)
  remove.props.onClick()
  f.snapshot.revision = 'new-revision'
  tree = f.render(Page)
  await button(tree, 'save').props.onClick()
  assert.equal(f.mutations.length, 0)
  tree = f.render(Page)
  assert.ok(elements(tree).some(node => node.props?.role === 'status' && node.children.includes('conflict')))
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
