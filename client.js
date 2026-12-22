window.__ModuleLoader__.load({
  id: 'dsh-writable-directories-local',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.inject(['configForms'], scope => {
          const form = scope.configForms.get('writable-directories')
          function Page() {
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
              if (roots.some(path => !path.startsWith('/') || path.includes('\0') || path === '/')) {
                setMessage('请使用非根目录的 Linux 绝对路径。')
                return
              }
              if (snapshot.revision !== baseRevision) {
                setMessage('配置已在别处修改；请重新打开本页后再保存。')
                return
              }
              setPending(true)
              setMessage('')
              try {
                const ok = await form.set('writableRoots', roots)
                if (!ok) throw new Error('设置被拒绝或发生冲突')
                setDirty(false)
                setMessage('已保存')
              } catch (error) {
                setMessage(`保存失败：${error instanceof Error ? error.message : String(error)}`)
              } finally {
                setPending(false)
              }
            }
            const ready = snapshot.status === 'ready'
            return h('section', { className: 'writable-dirs' },
              h('style', null, '.writable-dirs{max-width:800px;color:var(--dsw-alias-label-primary)}.writable-dirs h2{font-size:20px;margin:0 0 10px}.writable-dirs p{color:var(--dsw-alias-label-secondary);line-height:1.5}.writable-dirs textarea{box-sizing:border-box;width:100%;min-height:260px;resize:vertical;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;line-height:1.5}.writable-dirs button{margin-top:12px;padding:8px 16px;border:0;border-radius:6px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);cursor:pointer}.writable-dirs button:disabled{opacity:.5;cursor:not-allowed}.writable-dirs .status{margin-left:12px;color:var(--dsw-alias-label-secondary)}'),
              h('h2', null, '额外可写目录'),
              h('p', null, '每行一个已存在的绝对目录；仅在工作区可写模式生效。当前版本仅支持 Linux shell。'),
              h('textarea', {
                'aria-label': '额外可写目录，每行一个', value: draft, disabled: !ready || pending,
                spellCheck: false, placeholder: '/path/to/shared-directory',
                onChange: event => { setDraft(event.target.value); setDirty(true); setMessage('') },
              }),
              h('div', null,
                h('button', { type: 'button', disabled: !ready || !snapshot.writable || !dirty || pending, onClick: save }, pending ? '保存中…' : '保存'),
                h('span', { className: 'status', role: 'status' }, message || (!ready ? '设置尚不可用' : !snapshot.writable ? '设置当前不可写' : '')),
              ),
            )
          }
          scope.slots.inject('settings.section', () => scope.slots.register({
            name: 'settings.section', id: 'writable-directories', order: 26, label: '额外可写目录',
          }, Page))
        })
      },
    }
  },
})
