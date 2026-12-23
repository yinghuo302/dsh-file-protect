window.__ModuleLoader__.load({
  id: 'dsh-writable-directories-local',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const icons = {
      shield: [h('path', { d: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11', key: 'a' }), h('path', { d: 'm9 12 2 2 4-4', key: 'b' })],
      folder: [h('path', { d: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', key: 'a' }), h('path', { d: 'M3 10h18', key: 'b' })],
      eye: [h('path', { d: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z', key: 'a' }), h('circle', { cx: 12, cy: 12, r: 3, key: 'b' })],
      lock: [h('rect', { x: 5, y: 10, width: 14, height: 11, rx: 2, key: 'a' }), h('path', { d: 'M8 10V7a4 4 0 0 1 8 0v3m-4 4v3', key: 'b' })],
      alert: [h('path', { d: 'M12 3 2.5 20h19L12 3z', key: 'a' }), h('path', { d: 'M12 9v4m0 3h.01', key: 'b' })],
    }
    function icon(name, className) {
      return h('svg', { className, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, icons[name])
    }
    const styles = `
      .writable-dirs{box-sizing:border-box;width:100%;max-width:1040px;color:var(--dsw-alias-label-primary);padding:2px 0 32px}
      .writable-dirs *{box-sizing:border-box}
      .writable-dirs-header{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:24px}
      .writable-dirs-heading{display:flex;align-items:flex-start;gap:13px;min-width:0}
      .writable-dirs-mark,.writable-dirs-icon{display:flex;align-items:center;justify-content:center;flex:none;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
      .writable-dirs-mark{width:40px;height:40px;border-radius:12px}
      .writable-dirs-icon{width:34px;height:34px;border-radius:10px}
      .writable-dirs-mark svg{width:21px;height:21px}.writable-dirs-icon svg{width:18px;height:18px}
      .writable-dirs h2,.writable-dirs h3,.writable-dirs p{margin:0}
      .writable-dirs h2{font-size:20px;line-height:1.35;font-weight:650;letter-spacing:-.02em}
      .writable-dirs h3{font-size:14px;line-height:1.4;font-weight:650}
      .writable-dirs-subtitle,.writable-dirs-description{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55}
      .writable-dirs .writable-dirs-subtitle,.writable-dirs .writable-dirs-description{margin-top:4px}
      .writable-dirs-badge{display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap;padding:5px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.2}
      .writable-dirs-badge:before{content:'';width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary)}
      .writable-dirs-badge[data-state=dirty]:before{background:var(--dsw-alias-state-warn-primary)}
      .writable-dirs-badge[data-state=unavailable]:before{background:var(--dsw-alias-state-idle-primary)}
      .writable-dirs-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px}
      .writable-dirs-card{min-width:0;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
      .writable-dirs-card-heading{display:flex;align-items:flex-start;gap:10px;margin-bottom:13px}
      .writable-dirs-card-copy{min-width:0;padding-top:1px}
      .writable-dirs textarea{display:block;width:100%;min-height:156px;resize:vertical;padding:11px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;outline:none;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:12px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace}
      .writable-dirs input[type=text]{display:block;width:100%;padding:9px 12px;margin-bottom:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace}
      .writable-dirs-workspaces{margin-top:14px}.writable-dirs-workspace{margin-top:12px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
      .writable-dirs-action{padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);cursor:pointer}
      .writable-dirs textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.7}
      .writable-dirs textarea:focus-visible,.writable-dirs-switch:focus-visible,.writable-dirs-save:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .writable-dirs textarea:disabled{opacity:.65}
      .writable-dirs-field-footer{display:flex;justify-content:space-between;gap:8px;margin-top:9px;color:var(--dsw-alias-label-secondary);font-size:11px}
      .writable-dirs-rules{margin-top:14px;padding:16px 16px 0}
      .writable-dirs-rules .writable-dirs-card-heading{margin-bottom:5px}
      .writable-dirs-option{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;border-top:1px solid var(--dsw-alias-border-l1);cursor:pointer}
      .writable-dirs-option-copy{display:block;min-width:0}.writable-dirs-option-title{display:block;font-size:13px;font-weight:600;line-height:1.4}
      .writable-dirs-option-help{display:block;margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}
      .writable-dirs-switch{position:relative;appearance:none;flex:none;width:36px;height:21px;margin:0;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;transition:background .15s ease}
      .writable-dirs-switch:before{content:'';position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .15s ease}
      .writable-dirs-switch:checked{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary)}
      .writable-dirs-switch:checked:before{transform:translateX(15px);background:var(--dsw-alias-bg-base)}
      .writable-dirs-switch:disabled{opacity:.5;cursor:not-allowed}
      .writable-dirs-notice{display:flex;align-items:flex-start;gap:9px;margin-top:14px;padding:11px 13px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}
      .writable-dirs-notice svg{width:16px;height:16px;flex:none;margin-top:1px;color:var(--dsw-alias-state-warn-primary)}
      .writable-dirs-footer{display:flex;align-items:center;justify-content:flex-end;gap:12px;margin-top:18px}
      .writable-dirs-status{min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;text-align:right;overflow-wrap:anywhere}
      .writable-dirs-save{flex:none;min-width:90px;padding:8px 16px;border:1px solid var(--dsw-alias-brand-primary);border-radius:8px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font:inherit;font-size:13px;font-weight:600;line-height:1.3;cursor:pointer}
      .writable-dirs-save:disabled{opacity:.5;cursor:not-allowed}
      @media(max-width:600px){.writable-dirs-header{flex-direction:column;gap:10px}.writable-dirs-badge{margin-left:53px}.writable-dirs-footer{align-items:flex-end}}
      @media(prefers-reduced-motion:reduce){.writable-dirs-switch,.writable-dirs-switch:before{transition:none}}
    `
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.inject(['configForms', 'locale'], scope => {
          const namespace = 'writable-directories'
          scope.effect(() => scope.locale.register(namespace, 'zh', {
            title: '文件访问与密钥保护', subtitle: '管理额外可写目录、隐藏路径和敏感内容防护。',
            workspaces: '工作区附加目录', workspaceHelp: '为指定工作区单独配置，每行一个附加目录。', workspacePath: '工作区主目录绝对路径', addWorkspace: '添加工作区', removeWorkspace: '移除', duplicateWorkspace: '工作区路径不能重复。',
            writable: '全局可写目录', detail: '仅在工作区可写模式生效。Windows 上仅文件工具支持额外目录。',
            label: '额外可写目录，每行一个', hidden: '隐藏的文件与目录', hiddenDetail: '阻止访问指定路径；无效路径将阻止工具调用。',
            hiddenLabel: '隐藏路径，每行一个', protectNames: '保护敏感文件名', protectNamesHelp: '拦截 .env、私钥和常见凭据文件。',
            maskSecrets: '密钥结果掩码', maskSecretsHelp: '对工具结果中识别出的密钥和口令进行掩码。',
            rules: '防护规则', rulesDetail: '设置应用于当前配置档案中的所有会话。',
            pathHint: '每行一个绝对路径', pathCount: '条路径', unsaved: '有未保存的更改', synced: '设置已同步', loading: '正在加载设置',
            limits: '路径拦截和密钥掩码并非安全隔离；Shell、任意程序、编码内容、图片及部分结果通道可能绕过。',
            invalid: '请输入有效的绝对路径；附加目录不能是根目录，工作区路径不能包含 . 或 .. 段。', hiddenSpaces: '隐藏路径不能以空格开头或结尾，请检查输入。', conflict: '配置已在别处修改；请重新打开本页后再保存。',
            refused: '设置被拒绝或发生冲突', saved: '已保存', failed: '保存失败：', saving: '保存中…', save: '保存',
            unavailable: '设置尚不可用', readonly: '设置当前不可写',
          }))
          scope.effect(() => scope.locale.register(namespace, 'en', {
            title: 'File access and secret protection', subtitle: 'Manage writable directories, hidden paths, and sensitive content protection.',
            workspaces: 'Workspace-specific directories', workspaceHelp: 'Configure additional directories for each workspace, one per line.', workspacePath: 'Absolute workspace root path', addWorkspace: 'Add workspace', removeWorkspace: 'Remove', duplicateWorkspace: 'Workspace paths must not be duplicated.',
            writable: 'Global writable directories', detail: 'Applies in workspace-write mode. On Windows, only file tools support extra directories.',
            label: 'Additional writable directories, one per line', hidden: 'Hidden files and directories', hiddenDetail: 'Block access to specified paths. Invalid paths block tool calls.',
            hiddenLabel: 'Hidden paths, one per line', protectNames: 'Protect sensitive filenames', protectNamesHelp: 'Block access to .env, private keys, and common credential files.',
            maskSecrets: 'Mask secrets in results', maskSecretsHelp: 'Mask recognized credentials and passwords in tool results.',
            rules: 'Protection rules', rulesDetail: 'Settings apply to all sessions in the current profile.',
            pathHint: 'One absolute path per line', pathCount: 'paths', unsaved: 'Unsaved changes', synced: 'Settings synced', loading: 'Loading settings',
            limits: 'Path checks and masking are not isolation; shells, arbitrary programs, encoded content, images, and some result channels may bypass them.',
            invalid: 'Enter valid absolute paths; additional roots cannot be filesystem roots, and workspace paths cannot contain . or .. segments.', hiddenSpaces: 'Hidden paths cannot begin or end with whitespace.', conflict: 'Settings changed elsewhere; reopen this page before saving.',
            refused: 'Settings were rejected or changed elsewhere', saved: 'Saved', failed: 'Save failed: ', saving: 'Saving…', save: 'Save',
            unavailable: 'Settings are unavailable', readonly: 'Settings are read-only',
          }))
          const t = scope.locale.bind(namespace)
          const form = scope.configForms.get('writable-directories')
          function Page() {
            React.useSyncExternalStore(listener => scope.locale.subscribe(listener), () => scope.locale.getSnapshot())
            const snapshot = React.useSyncExternalStore(
              listener => form.subscribe(listener),
              () => form.getSnapshot(),
            )
            const [draft, setDraft] = React.useState('')
            const [hiddenDraft, setHiddenDraft] = React.useState('')
            const [workspaceDrafts, setWorkspaceDrafts] = React.useState([])
            const [protectNames, setProtectNames] = React.useState(true)
            const [maskSecrets, setMaskSecrets] = React.useState(true)
            const [dirty, setDirty] = React.useState(false)
            const [baseRevision, setBaseRevision] = React.useState(undefined)
            const [message, setMessage] = React.useState('')
            const [pending, setPending] = React.useState(false)
            React.useEffect(() => {
              if (snapshot.status !== 'ready' || dirty) return
              const roots = snapshot.value?.writableRoots
              setDraft(Array.isArray(roots) ? roots.join('\n') : '')
              const workspaces = snapshot.value?.workspaceRoots
              setWorkspaceDrafts(Array.isArray(workspaces) ? workspaces.map(item => ({ workspace: item.workspace || '', roots: Array.isArray(item.roots) ? item.roots.join('\n') : '' })) : [])
              const hidden = snapshot.value?.hiddenPaths
              setHiddenDraft(Array.isArray(hidden) ? hidden.join('\n') : '')
              setProtectNames(snapshot.value?.protectSensitiveNames !== false)
              setMaskSecrets(snapshot.value?.maskSecrets !== false)
              setBaseRevision(snapshot.revision)
            }, [snapshot, dirty])
            async function save() {
              const roots = [...new Set(draft.split(/\r?\n/).map(s => s.trim()).filter(Boolean))]
              const hiddenLines = hiddenDraft.split(/\r?\n/).filter(line => line.trim() !== '')
              if (hiddenLines.some(line => line !== line.trim())) {
                setMessage(t('hiddenSpaces'))
                return
              }
              const hidden = [...new Set(hiddenLines)]
              const absolutePath = path => {
                if (path.includes('\0') || /^(?:\\\\[?.]\\)/.test(path)) return false
                if (/^\/+[^/]/.test(path)) return true
                if (/^[a-zA-Z]:[\\/]+[^\\/]/.test(path)) return true
                return /^\\\\[^\\/]+[\\/][^\\/]+[\\/]+[^\\/]/.test(path)
              }
              const workspaceRoots = workspaceDrafts.map(item => ({ workspace: item.workspace.trim(), roots: [...new Set(item.roots.split(/\r?\n/).map(s => s.trim()).filter(Boolean))] }))
              const workspaceKeys = workspaceRoots.map(item => /^(?:[a-z]:[\\/]|\\\\)/i.test(item.workspace) ? item.workspace.replaceAll('/', '\\').replace(/\\+/g, '\\').replace(/\\+$/, '').toLowerCase() : item.workspace.replace(/\/+/g, '/').replace(/\/+$/, ''))
              const validWorkspace = path => !path.includes('\0') && !/^(?:\\\\[?.]\\)/.test(path) && !/(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(path) && (/^\//.test(path) || /^[a-z]:[\\/]/i.test(path) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(path))
              if (new Set(workspaceKeys).size !== workspaceKeys.length) { setMessage(t('duplicateWorkspace')); return }
              if (workspaceRoots.some(item => !validWorkspace(item.workspace)) || [...roots, ...hidden, ...workspaceRoots.flatMap(item => item.roots)].some(path => !absolutePath(path)) || hidden.some(path => /[*?[\]{}]/.test(path))) {
                setMessage(t('invalid'))
                return
              }
              if (snapshot.revision !== baseRevision) {
                setMessage(t('conflict'))
                return
              }
              setPending(true)
              setMessage('')
              try {
                const ok = await form.mutate([
                  { op: 'set', path: ['writableRoots'], value: roots },
                  { op: 'set', path: ['workspaceRoots'], value: workspaceRoots },
                  { op: 'set', path: ['hiddenPaths'], value: hidden },
                  { op: 'set', path: ['protectSensitiveNames'], value: protectNames },
                  { op: 'set', path: ['maskSecrets'], value: maskSecrets },
                ], baseRevision)
                if (!ok) throw new Error(t('refused'))
                setDirty(false)
                setMessage(t('saved'))
              } catch (error) {
                setMessage(`${t('failed')}${error instanceof Error ? error.message : String(error)}`)
              } finally {
                setPending(false)
              }
            }
            const ready = snapshot.status === 'ready'
            const countPaths = value => value.split(/\r?\n/).filter(line => line.trim()).length
            const fieldFooter = value => h('div', { className: 'writable-dirs-field-footer' },
              h('span', null, t('pathHint')), h('span', null, `${countPaths(value)} ${t('pathCount')}`))
            const option = (checked, setChecked, title, help) => h('label', { className: 'writable-dirs-option' },
              h('span', { className: 'writable-dirs-option-copy' },
                h('span', { className: 'writable-dirs-option-title' }, t(title)),
                h('span', { className: 'writable-dirs-option-help' }, t(help))),
              h('input', { className: 'writable-dirs-switch', type: 'checkbox', checked, disabled: !ready || pending,
                onChange: event => { setChecked(event.target.checked); setDirty(true); setMessage('') } }))
            return h('section', { className: 'writable-dirs' },
              h('style', null, styles),
              h('header', { className: 'writable-dirs-header' },
                h('div', { className: 'writable-dirs-heading' },
                  h('span', { className: 'writable-dirs-mark' }, icon('shield')),
                  h('div', null, h('h2', null, t('title')), h('p', { className: 'writable-dirs-subtitle' }, t('subtitle')))),
                h('span', { className: 'writable-dirs-badge', 'data-state': !ready || !snapshot.writable ? 'unavailable' : dirty ? 'dirty' : 'synced' }, !ready ? t('loading') : !snapshot.writable ? t('readonly') : dirty ? t('unsaved') : t('synced'))),
              h('div', { className: 'writable-dirs-grid' },
                h('section', { className: 'writable-dirs-card', 'aria-labelledby': 'writable-dirs-write-title' },
                  h('div', { className: 'writable-dirs-card-heading' },
                    h('span', { className: 'writable-dirs-icon' }, icon('folder')),
                    h('div', { className: 'writable-dirs-card-copy' },
                      h('h3', { id: 'writable-dirs-write-title' }, t('writable')),
                      h('p', { className: 'writable-dirs-description', id: 'writable-dirs-write-help' }, t('detail')))),
                  h('textarea', {
                    'aria-label': t('label'), 'aria-describedby': 'writable-dirs-write-help', value: draft, disabled: !ready || pending,
                    spellCheck: false, placeholder: '/path/to/shared-directory',
                    onChange: event => { setDraft(event.target.value); setDirty(true); setMessage('') },
                  }), fieldFooter(draft)),
                h('section', { className: 'writable-dirs-card', 'aria-labelledby': 'writable-dirs-hidden-title' },
                  h('div', { className: 'writable-dirs-card-heading' },
                    h('span', { className: 'writable-dirs-icon' }, icon('eye')),
                    h('div', { className: 'writable-dirs-card-copy' },
                      h('h3', { id: 'writable-dirs-hidden-title' }, t('hidden')),
                      h('p', { className: 'writable-dirs-description', id: 'writable-dirs-hidden-help' }, t('hiddenDetail')))),
                  h('textarea', {
                    'aria-label': t('hiddenLabel'), 'aria-describedby': 'writable-dirs-hidden-help', value: hiddenDraft, disabled: !ready || pending,
                    spellCheck: false, placeholder: '/path/to/private-file-or-directory',
                    onChange: event => { setHiddenDraft(event.target.value); setDirty(true); setMessage('') },
                  }), fieldFooter(hiddenDraft))),
              h('section', { className: 'writable-dirs-card writable-dirs-workspaces' },
                h('div', { className: 'writable-dirs-card-heading' },
                  h('span', { className: 'writable-dirs-icon' }, icon('folder')),
                  h('div', { className: 'writable-dirs-card-copy' }, h('h3', null, t('workspaces')), h('p', { className: 'writable-dirs-description' }, t('workspaceHelp')))),
                workspaceDrafts.map((item, index) => {
                  const update = patch => { setWorkspaceDrafts(current => current.map((row, i) => i === index ? { ...row, ...patch } : row)); setDirty(true); setMessage('') }
                  return h('div', { className: 'writable-dirs-workspace', key: index },
                    h('input', { type: 'text', 'aria-label': t('workspacePath'), placeholder: t('workspacePath'), value: item.workspace, disabled: !ready || pending, onChange: event => update({ workspace: event.target.value }) }),
                    h('textarea', { 'aria-label': t('label'), placeholder: '/path/to/additional-directory', value: item.roots, disabled: !ready || pending, spellCheck: false, onChange: event => update({ roots: event.target.value }) }),
                    h('div', { className: 'writable-dirs-field-footer' }, h('span', null, `${countPaths(item.roots)} ${t('pathCount')}`), h('button', { className: 'writable-dirs-action', type: 'button', disabled: !ready || pending, onClick: () => { setWorkspaceDrafts(current => current.filter((_, i) => i !== index)); setDirty(true); setMessage('') } }, t('removeWorkspace'))))
                }),
                h('button', { className: 'writable-dirs-action', type: 'button', disabled: !ready || pending, onClick: () => { setWorkspaceDrafts(current => [...current, { workspace: '', roots: '' }]); setDirty(true); setMessage('') } }, t('addWorkspace'))),
              h('section', { className: 'writable-dirs-card writable-dirs-rules', 'aria-labelledby': 'writable-dirs-rules-title' },
                h('div', { className: 'writable-dirs-card-heading' },
                  h('span', { className: 'writable-dirs-icon' }, icon('lock')),
                  h('div', { className: 'writable-dirs-card-copy' },
                    h('h3', { id: 'writable-dirs-rules-title' }, t('rules')),
                    h('p', { className: 'writable-dirs-description' }, t('rulesDetail')))),
                option(protectNames, setProtectNames, 'protectNames', 'protectNamesHelp'),
                option(maskSecrets, setMaskSecrets, 'maskSecrets', 'maskSecretsHelp')),
              h('div', { className: 'writable-dirs-notice' }, icon('alert'), h('span', null, t('limits'))),
              h('footer', { className: 'writable-dirs-footer' },
                h('span', { className: 'writable-dirs-status', role: 'status' }, message || (!ready ? t('unavailable') : !snapshot.writable ? t('readonly') : '')),
                h('button', { className: 'writable-dirs-save', type: 'button', disabled: !ready || !snapshot.writable || !dirty || pending, onClick: save }, pending ? t('saving') : t('save'))),
            )
          }
          scope.slots.inject('settings.section', () => scope.slots.register({
            name: 'settings.section', id: 'writable-directories', order: 26, label: () => t('title'),
          }, Page))
        })
      },
    }
  },
})
