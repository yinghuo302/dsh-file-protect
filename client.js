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
            title: '额外可写目录', detail: '每行一个已存在的绝对目录；仅在工作区可写模式生效。Windows 上仅文件工具支持额外目录。',
            label: '额外可写目录，每行一个', invalid: '请输入非根目录的 Linux 或 Windows 绝对路径。', conflict: '配置已在别处修改；请重新打开本页后再保存。',
            refused: '设置被拒绝或发生冲突', saved: '已保存', failed: '保存失败：', saving: '保存中…', save: '保存',
            unavailable: '设置尚不可用', readonly: '设置当前不可写',
          }))
          scope.effect(() => scope.locale.register(namespace, 'en', {
            title: 'Additional writable directories', detail: 'One existing absolute directory per line. Applies in workspace-write mode; on Windows only file tools support additional directories.',
            label: 'Additional writable directories, one per line', invalid: 'Enter non-root absolute Linux or Windows paths.', conflict: 'Settings changed elsewhere; reopen this page before saving.',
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
            const [dirty, setDirty] = React.useState(false)
            const [baseRevision, setBaseRevision] = React.useState(undefined)
            const [message, setMessage] = React.useState('')
            const [pending, setPending] = React.useState(false)
            React.useEffect(() => {
              if (snapshot.status !== 'ready' || dirty) return
              const roots = snapshot.value?.writableRoots
              setDraft(Array.isArray(roots) ? roots.join('\n') : '')
              setBaseRevision(snapshot.revision)
            }, [snapshot, dirty])
            async function save() {
              const roots = [...new Set(draft.split(/\r?\n/).map(s => s.trim()).filter(Boolean))]
              const absolutePath = path => {
                if (path.includes('\0') || /^(?:\\\\[?.]\\)/.test(path)) return false
                if (/^\/+[^/]/.test(path)) return true
                if (/^[a-zA-Z]:[\\/]+[^\\/]/.test(path)) return true
                return /^\\\\[^\\/]+[\\/][^\\/]+[\\/]+[^\\/]/.test(path)
              }
              if (roots.some(path => !absolutePath(path))) {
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
                const ok = await form.set('writableRoots', roots)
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
              h('style', null, '.writable-dirs{max-width:800px;color:var(--dsw-alias-label-primary)}.writable-dirs h2{font-size:20px;margin:0 0 10px}.writable-dirs p{color:var(--dsw-alias-label-secondary);line-height:1.5}.writable-dirs textarea{box-sizing:border-box;width:100%;min-height:260px;resize:vertical;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;line-height:1.5}.writable-dirs button{margin-top:12px;padding:8px 16px;border:0;border-radius:6px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);cursor:pointer}.writable-dirs button:disabled{opacity:.5;cursor:not-allowed}.writable-dirs .status{margin-left:12px;color:var(--dsw-alias-label-secondary)}'),
              h('h2', null, t('title')),
              h('p', null, t('detail')),
              h('textarea', {
                'aria-label': t('label'), value: draft, disabled: !ready || pending,
                spellCheck: false, placeholder: '/path/to/shared-directory',
                onChange: event => { setDraft(event.target.value); setDirty(true); setMessage('') },
              }),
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
