window.__ModuleLoader__.load({
  id: 'dsh-writable-directories-local',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.inject(['configForms', 'locale'], scope => {
          const namespace = 'writable-directories'
          scope.effect(() => scope.locale.register(namespace, 'zh', {
            title: '文件访问与密钥保护', writable: '额外可写目录', detail: '每行一个已存在的绝对目录；仅在工作区可写模式生效。Windows 上仅文件工具支持额外目录。',
            label: '额外可写目录，每行一个', hidden: '隐藏的文件与目录', hiddenDetail: '每行一个运行主机的绝对路径；路径无效时将阻止工具调用。尽力拦截访问并隐藏结果中的路径。',
            hiddenLabel: '隐藏路径，每行一个', protectNames: '保护常见敏感文件名（如 .env、私钥和凭据）', maskSecrets: '对工具结果中的已知密钥格式进行掩码',
            limits: '路径拦截和密钥掩码并非安全隔离；Shell、任意程序、编码内容、图片及部分结果通道可能绕过。',
            invalid: '请输入非根目录的 Linux 或 Windows 绝对路径。', hiddenSpaces: '隐藏路径不能以空格开头或结尾，请检查输入。', conflict: '配置已在别处修改；请重新打开本页后再保存。',
            refused: '设置被拒绝或发生冲突', saved: '已保存', failed: '保存失败：', saving: '保存中…', save: '保存',
            unavailable: '设置尚不可用', readonly: '设置当前不可写',
          }))
          scope.effect(() => scope.locale.register(namespace, 'en', {
            title: 'File access and secret protection', writable: 'Additional writable directories', detail: 'One existing absolute directory per line. Applies in workspace-write mode; on Windows only file tools support additional directories.',
            label: 'Additional writable directories, one per line', hidden: 'Hidden files and directories', hiddenDetail: 'One absolute path on the host per line. Invalid paths block tool calls. Access and result masking are best effort.',
            hiddenLabel: 'Hidden paths, one per line', protectNames: 'Protect common sensitive filenames such as .env and private keys', maskSecrets: 'Mask known credential formats in tool results',
            limits: 'Path checks and masking are not isolation; shells, arbitrary programs, encoded content, images, and some result channels may bypass them.',
            invalid: 'Enter non-root absolute Linux or Windows paths.', hiddenSpaces: 'Hidden paths cannot begin or end with whitespace.', conflict: 'Settings changed elsewhere; reopen this page before saving.',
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
              if ([...roots, ...hidden].some(path => !absolutePath(path)) || hidden.some(path => /[*?[\]{}]/.test(path))) {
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
            return h('section', { className: 'writable-dirs' },
              h('style', null, '.writable-dirs{max-width:800px;color:var(--dsw-alias-label-primary)}.writable-dirs h2{font-size:20px;margin:0 0 10px}.writable-dirs p{color:var(--dsw-alias-label-secondary);line-height:1.5}.writable-dirs textarea{box-sizing:border-box;width:100%;min-height:140px;resize:vertical;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;line-height:1.5}.writable-dirs-option{display:flex;gap:8px;align-items:center;margin-top:12px}.writable-dirs h3{margin:18px 0 4px}.writable-dirs button{margin-top:12px;padding:8px 16px;border:0;border-radius:6px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);cursor:pointer}.writable-dirs button:disabled{opacity:.5;cursor:not-allowed}.writable-dirs .status{margin-left:12px;color:var(--dsw-alias-label-secondary)}'),
              h('h2', null, t('title')),
              h('h3', null, t('writable')),
              h('p', null, t('detail')),
              h('textarea', {
                'aria-label': t('label'), value: draft, disabled: !ready || pending,
                spellCheck: false, placeholder: '/path/to/shared-directory',
                onChange: event => { setDraft(event.target.value); setDirty(true); setMessage('') },
              }),
              h('h3', null, t('hidden')),
              h('p', null, t('hiddenDetail')),
              h('textarea', {
                'aria-label': t('hiddenLabel'), value: hiddenDraft, disabled: !ready || pending,
                spellCheck: false, placeholder: '/path/to/private-file-or-directory',
                onChange: event => { setHiddenDraft(event.target.value); setDirty(true); setMessage('') },
              }),
              h('label', { className: 'writable-dirs-option' },
                h('input', { type: 'checkbox', checked: protectNames, disabled: !ready || pending, onChange: event => { setProtectNames(event.target.checked); setDirty(true); setMessage('') } }),
                t('protectNames')),
              h('label', { className: 'writable-dirs-option' },
                h('input', { type: 'checkbox', checked: maskSecrets, disabled: !ready || pending, onChange: event => { setMaskSecrets(event.target.checked); setDirty(true); setMessage('') } }),
                t('maskSecrets')),
              h('p', null, t('limits')),
              h('div', null,
                h('button', { type: 'button', disabled: !ready || !snapshot.writable || !dirty || pending, onClick: save }, pending ? t('saving') : t('save')),
                h('span', { className: 'status', role: 'status' }, message || (!ready ? t('unavailable') : !snapshot.writable ? t('readonly') : '')),
              ),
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
