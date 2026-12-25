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
    function pathKey(path, style) {
      const windows = style === 'win32' ? /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path) : style === 'posix' ? false : /^(?:[a-z]:[\\/]|\\\\)/i.test(path)
      const text = windows ? path.replaceAll('\\', '/').toLowerCase() : path
      const prefix = windows && text.startsWith('//') ? '//' : windows ? text.slice(0, 2) + '/' : '/'
      const rest = prefix === '//' ? text.slice(2) : windows ? text.slice(2) : text
      const parts = []
      for (const part of rest.split('/')) {
        if (!part || part === '.') continue
        if (part === '..') { if (parts.length > (prefix === '//' ? 2 : 0)) parts.pop() }
        else parts.push(part)
      }
      return prefix + parts.join('/')
    }
    function validNonRootPath(path, style) {
      if (typeof path !== 'string' || /[\x00-\x1f\x7f]/.test(path) || /^(?:\\\\[?.]\\)/.test(path)) return false
      const qualified = style === 'win32' ? /^[a-z]:[\\/]+[^\\/]/i.test(path) || /^\\\\[^\\/]+[\\/][^\\/]+[\\/]+[^\\/]/.test(path) : style === 'posix' && /^\/+[^/]/.test(path)
      if (!qualified) return false
      const normalized = pathKey(path, style)
      return normalized !== '/' && !/^[a-z]:\/$/i.test(normalized) && !/^\/\/[^/]+\/[^/]+$/.test(normalized)
    }
    function matchingDescriptor(scope, snapshot) {
      try {
        const namespaces = scope.configForms.describe().getSnapshot().view?.namespaces
        const matches = Array.isArray(namespaces) ? namespaces.filter(row => row.ns === 'writable-directories') : []
        if (matches.length !== 1 || matches[0].revision !== snapshot.revision || JSON.stringify(matches[0].value) !== JSON.stringify(snapshot.value)) return undefined
        return matches[0]
      } catch { return undefined }
    }
    function hostPathStyle(scope, snapshot) {
      try {
        const schema = matchingDescriptor(scope, snapshot)?.schema
        const root = schema?.refs?.[schema.uid]
        const description = schema?.refs?.[root?.dict?.hiddenPaths]?.meta?.description
        if (description === 'Host path style: win32') return 'win32'
        if (description === 'Host path style: posix') return 'posix'
      } catch {}
      return undefined
    }
    function readRuleCatalog(scope, snapshot) {
      try {
        const schema = matchingDescriptor(scope, snapshot)?.schema
        const root = schema?.refs?.[schema.uid]
        const text = schema?.refs?.[root?.dict?.disabledNameRuleIds]?.meta?.description
        const catalog = JSON.parse(text)
        const groups = ['names', 'directories', 'allows', 'heuristics', 'masks']
        if (catalog.version !== 1 || !groups.every(key => Array.isArray(catalog[key]) && catalog[key].length <= 128 && catalog[key].every(rule => typeof rule.id === 'string' && typeof rule.match === 'string'))) return undefined
        return catalog
      } catch { return undefined }
    }
    function ruleLines(text) { return text.split(/\r?\n/).filter(line => line.trim() !== '') }
    function validExtraName(rule) {
      return typeof rule === 'string' && rule === rule.trim() && !!rule && rule.length <= 128 && !/[\\/\x00-\x1f\x7f?\[\]{}]/.test(rule) && (rule.match(/\*/g) ?? []).length <= 1 && rule !== '*'
    }
    function validExtraDir(rule) {
      return typeof rule === 'string' && rule === rule.trim() && !!rule && rule.length <= 128 && rule !== '.' && rule !== '..' && !/[\\/\x00-\x1f\x7f*?\[\]{}]/.test(rule)
    }
    function parseMaskPrefix(line) {
      const match = /^([A-Za-z0-9_-]{3,64}):([0-9]{1,3})$/.exec(line)
      if (!match || !/[A-Za-z]/.test(match[1])) return undefined
      const minSuffix = Number(match[2])
      return minSuffix >= 4 && minSuffix <= 128 ? { prefix: match[1], minSuffix } : undefined
    }
    function validHiddenPath(path, style) {
      if (typeof path !== 'string' || path !== path.trim() || /[\x00-\x1f\x7f*?[\]{}]/.test(path)) return false
      if (style === 'win32') return /^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/i.test(path)
      return style === 'posix' && path.startsWith('/')
    }
    function hiddenListNeedsRepair(value, style) {
      if (value === undefined) return false
      if (!Array.isArray(value)) return true
      if (value.length && !style) return true
      return value.some(path => typeof path !== 'string' || path === '' || path !== path.trim() || /[\x00-\x1f\x7f*?[\]{}]/.test(path) || (style && !validHiddenPath(path, style)))
    }
    function hiddenReplacementKey(snapshot, draft, style) {
      try { return JSON.stringify([snapshot.revision, snapshot.value?.hiddenPaths, draft, style ?? null]) } catch { return undefined }
    }
    const styles = `
      .writable-dirs{box-sizing:border-box;width:100%;max-width:1040px;color:var(--dsw-alias-label-primary);padding:2px 0 32px}
      .writable-dirs *{box-sizing:border-box}
      .writable-dirs-icon{display:flex;align-items:center;justify-content:center;flex:none;width:34px;height:34px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
      .writable-dirs-icon svg{width:18px;height:18px}
      .writable-dirs h3,.writable-dirs p{margin:0}
      .writable-dirs h3{font-size:14px;line-height:1.4;font-weight:650}
      .writable-dirs-description{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55}
      .writable-dirs .writable-dirs-description{margin-top:4px}
      .writable-dirs-tabs{display:flex;gap:4px;overflow-x:auto;margin-bottom:18px;padding:4px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2)}
      .writable-dirs-tab{flex:1;min-width:max-content;padding:9px 14px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer}
      .writable-dirs-tab[aria-selected=true]{border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-weight:600}
      .writable-dirs [hidden]{display:none!important}
      .writable-dirs-card{min-width:0;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
      .writable-dirs-card-heading{display:flex;align-items:flex-start;gap:10px;margin-bottom:13px}
      .writable-dirs-card-copy{min-width:0;padding-top:1px}
      .writable-dirs textarea{display:block;width:100%;min-height:156px;resize:vertical;padding:11px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;outline:none;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:12px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace}
      .writable-dirs input[type=text]{display:block;width:100%;padding:9px 12px;margin-bottom:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace}
      .writable-dirs-action{padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);cursor:pointer}
      .writable-dirs textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.7}
      .writable-dirs textarea:focus-visible,.writable-dirs-switch:focus-visible,.writable-dirs-save:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .writable-dirs textarea:disabled{opacity:.65}
      .writable-dirs-field-footer{display:flex;justify-content:space-between;gap:8px;margin-top:9px;color:var(--dsw-alias-label-secondary);font-size:11px}
      .writable-dirs-rules{margin-top:14px;padding:16px 16px 0}
      .writable-dirs [role=tabpanel]>.writable-dirs-rules:first-child{margin-top:0}
      .writable-dirs-rules .writable-dirs-card-heading{margin-bottom:5px}
      .writable-dirs-policy{margin-top:14px}.writable-dirs-policy-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}.writable-dirs-policy-head .writable-dirs-card-heading{flex:1;min-width:240px}.writable-dirs-policy-search{width:min(260px,100%)!important;margin:0!important}
      .writable-dirs-rule-group{border-top:1px solid var(--dsw-alias-border-l1);padding:12px 0}.writable-dirs-rule-group summary{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;font-size:13px;font-weight:600;list-style:none}.writable-dirs-rule-group summary::-webkit-details-marker{display:none}.writable-dirs-rule-group summary:after{content:'+';font-size:17px;color:var(--dsw-alias-label-secondary)}.writable-dirs-rule-group[open] summary:after{content:'−'}
      .writable-dirs-rule-count{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:400}.writable-dirs-rule-list{max-height:340px;overflow:auto;margin-top:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px}.writable-dirs-rule{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-top:1px solid var(--dsw-alias-border-l1)}.writable-dirs-rule:first-child{border-top:0}.writable-dirs-rule-copy{min-width:0;flex:1}.writable-dirs-rule-code{display:block;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--dsw-alias-label-primary)}.writable-dirs-rule-id{display:block;margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:11px;overflow-wrap:anywhere}.writable-dirs-rule input{flex:none}.writable-dirs-rule-help{margin:8px 0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.5}.writable-dirs-rule-editor{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:12px;padding:12px 0}.writable-dirs-rule-editor label{display:block;font-size:12px;font-weight:600}.writable-dirs-rule-editor textarea{min-height:90px;margin-top:7px;font-weight:400}.writable-dirs-confirm{margin-top:12px;padding:12px;border:1px solid var(--dsw-alias-state-warn-primary);border-radius:9px;background:var(--dsw-alias-bg-layer-2)}.writable-dirs-confirm button{margin-top:9px}.writable-dirs-rule-empty{padding:12px;color:var(--dsw-alias-label-secondary);font-size:12px}
      .writable-dirs button:focus-visible,.writable-dirs summary:focus-visible,.writable-dirs input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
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
      .wd-launch{display:flex;align-items:center;gap:10px;width:100%;padding:8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;text-align:left;font:inherit}.wd-launch:hover{background:var(--dsw-alias-bg-layer-2)}.wd-launch svg{width:18px;height:18px}
      .wd-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:18px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 30%,transparent)}
      .wd-dialog{width:min(620px,100%);max-height:min(80vh,720px);overflow:auto;padding:22px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:0 16px 48px color-mix(in srgb,var(--dsw-alias-label-primary) 20%,transparent)}
      .wd-dialog h2,.wd-dialog p{margin:0}.wd-dialog h2{font-size:17px}.wd-header,.wd-footer,.wd-row{display:flex;align-items:center;gap:12px}.wd-header{justify-content:space-between}.wd-header button,.wd-footer button,.wd-row button{border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-2);color:inherit;padding:7px 10px;cursor:pointer}.wd-label{margin:20px 0 8px;color:var(--dsw-alias-label-secondary);font-size:12px}.wd-row{padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;margin-bottom:8px}.wd-row svg{width:18px;height:18px;flex:none}.wd-path{flex:1;min-width:0;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,monospace}.wd-note{color:var(--dsw-alias-label-secondary);font-size:12px}.wd-footer{margin-top:18px;flex-wrap:wrap}.wd-dialog input{width:100%;margin-top:10px;padding:9px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-base);color:inherit}.wd-error{margin-top:10px;color:var(--dsw-alias-state-warn-primary);font-size:12px}
      .wd-dialog :is(button,input,summary,.wd-workspace-confirm):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .wd-workspaces{margin-top:18px;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1)}.wd-workspaces summary{cursor:pointer;font-size:12px;font-weight:600}.wd-workspaces .wd-row{align-items:flex-start;margin-top:10px}.wd-workspace-roots{display:block;margin-top:4px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}.wd-workspace-confirm{margin-top:8px;padding:10px;border:1px solid var(--dsw-alias-state-warn-primary);border-radius:8px}.wd-workspace-confirm .wd-footer{margin-top:8px}
      @media(max-width:600px){.writable-dirs-footer{align-items:flex-end}}
      @media(prefers-reduced-motion:reduce){.writable-dirs-switch,.writable-dirs-switch:before{transition:none}}
    `
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.inject(['configForms', 'locale'], scope => {
          const namespace = 'writable-directories'
          scope.effect(() => scope.locale.register(namespace, 'zh', {
            title: '文件访问与密钥保护',
            folderAction: '工作区目录', primaryRoot: '主工作区', extraRoots: '附加可写目录', noSession: '添加目录需要先打开工作区会话；下方可清理已有配置。', noRoots: '尚未添加附加目录', addFolder: '添加目录', manualAdd: '输入路径', confirmGrant: '确认授予此工作区写入权限？', confirmAdd: '确认添加', cancel: '取消', close: '关闭', remove: '移除', pathPlaceholder: '目录绝对路径', duplicate: '该目录已添加。', workspaceChanged: '工作区已切换，请重新打开。', configured: '已配置；实际授权取决于目录是否有效。',
            workspaces: '管理全部工作区配置', noWorkspaceEntries: '尚未配置工作区附加目录。', removeWorkspace: '移除工作区配置', confirmRemoveWorkspace: '确认移除', confirmRemoveWorkspaceHelp: '将移除该配置。若存在物理路径别名冲突，剩余工作区的附加目录可能重新获得写入权限；请核对以下剩余配置。', remainingWorkspaces: '其余工作区及附加目录', noneRemaining: '无剩余工作区配置。', unknownWorkspace: '无效的工作区记录', invalidWorkspaceConfig: '工作区配置格式无效，请在原始配置中修正。', duplicateWorkspace: '当前工作区存在重复配置，请在下方逐条检查并移除。', sectionTabs: '设置分类',
            writable: '全局可写目录', detail: '仅在工作区可写模式生效。Windows Shell 支持仍需实机验证。',
            label: '额外可写目录，每行一个', hidden: '隐藏的文件与目录', hiddenDetail: '阻止访问指定路径；无效路径将阻止工具调用。',
            hiddenLabel: '隐藏路径，每行一个', protectNames: '保护敏感文件名', protectNamesHelp: '拦截 .env、私钥和常见凭据文件。',
            maskSecrets: '密钥结果掩码', maskSecretsHelp: '对工具结果中识别出的密钥和口令进行掩码。',
            windowsShell: 'Windows Shell 多目录（实验性）', windowsShellHelp: '默认关闭；启用会留下持久 ACL。目录移动后旧目录可能保留写入授权。尚未在 Windows 实机验证。',
            rules: '防护规则', rulesDetail: '设置应用于当前配置档案中的所有会话。',
            rulePanel: '规则明细', rulePanelHelp: '逐条查看和调整；显式隐藏路径始终优先于名称例外。', ruleSearch: '搜索规则、模式或 ID', ruleNames: '敏感文件名', ruleDirs: '敏感目录名', ruleAllows: '示例文件名例外', ruleHeuristics: '通配符保守检查', ruleMasks: '结果掩码规则', ruleToggle: '启用规则', ruleEnabled: '启用', ruleExclusions: '排除模式', ruleTotal: '条', ruleNone: '没有匹配的规则', ruleUnavailable: '规则目录尚不可用，请更新并重启插件。', ruleMasterOff: '总开关当前关闭；以下设置会保留。', exampleAllowHelp: '启用例外会放行示例文件名，停用例外会恢复名称检查；显式隐藏路径始终优先。', globHelp: '自定义名称规则存在时，默认保守拦截通配符文件选择器；可单独关闭 custom-glob。显式隐藏路径检查始终保留。',
            ruleCustom: '自定义规则', ruleCustomHelp: '每行一条；文件名只支持最多一个 *，目录名不支持通配符。命中 ID 从 0 开始对应行号；Shell 文本扫描可能保守拦截。', extraNames: '额外文件名模式', extraDirs: '额外目录名', allowPaths: '名称规则路径例外', allowPathsHelp: '绝对路径；目录包含子目录。只影响名称规则，不覆盖隐藏路径；符号链接目标须留在范围内；例外路径不能含 . 或 ..，带通配符或 .. 的输入不享受例外。', maskPrefixes: '自定义掩码前缀', maskPrefixesHelp: '每行“前缀:最少后缀长度”，如 demo_:16；仅字母、数字、_、-。命中 ID 从 0 开始对应行号；不要输入真实密钥。', invalidRule: '规则格式无效，请检查输入。', invalidStoredRules: '已保存的规则存在无效或无法验证的条目；修改对应列表会替换原值。', invalidStoredOptions: '已保存的防护开关无效；请手动调整对应开关并确认修复。', unknownRules: '未知的已停用规则：请移除后保存，否则工具调用会被保守拒绝。', removeUnknown: '移除未知规则', policyConfirm: '请确认防护规则变更；停用规则或添加例外可能降低保护。', policyDisabled: '停用', policyEnabled: '启用', policyAllowEnabled: '启用例外（放行）', policyAllowDisabled: '停用例外（恢复检查）', policyUpdated: '更新', confirmPolicySave: '确认规则变更并保存',
            pathHint: '每行一个绝对路径', pathCount: '条路径', unsaved: '有未保存的更改', synced: '设置已同步', loading: '正在加载设置',
            limits: '路径拦截和密钥掩码并非安全隔离；Shell、任意程序、编码内容、图片及部分结果通道可能绕过。',
            invalid: '请输入有效的绝对路径；附加目录不能是根目录。', hiddenSpaces: '隐藏路径不能以空格开头或结尾，请检查输入。', hiddenRepairRequired: '原配置含无效条目，或暂时无法确认其有效性；如需按编辑框替换，请先明确确认。', confirmHiddenReplacement: '确认替换隐藏路径列表', hiddenReplacementConfirmed: '已确认替换，保存后可能改变保护范围。', hostUnknown: '无法确定主机路径格式，请连接主机后再修改路径。', unsupportedWorkspace: 'Windows 网络或设备工作区不支持工作区级目录配置。', conflict: '配置已在别处修改；请重新打开本页后再保存。',
            refused: '设置被拒绝或发生冲突', saved: '已保存', failed: '保存失败：', saving: '保存中…', save: '保存',
            unavailable: '设置尚不可用', readonly: '设置当前不可写',
          }))
          scope.effect(() => scope.locale.register(namespace, 'en', {
            title: 'File access and secret protection',
            folderAction: 'Workspace folders', primaryRoot: 'Primary workspace', extraRoots: 'Additional writable folders', noSession: 'Open a workspace session to add folders; existing entries can be removed below.', noRoots: 'No additional folders', addFolder: 'Add folder', manualAdd: 'Enter path', confirmGrant: 'Allow this workspace to write to this folder?', confirmAdd: 'Confirm', cancel: 'Cancel', close: 'Close', remove: 'Remove', pathPlaceholder: 'Absolute directory path', duplicate: 'This folder is already listed.', workspaceChanged: 'Workspace changed; reopen this dialog.', configured: 'Configured; actual access depends on directory validity.',
            workspaces: 'Manage all workspace configurations', noWorkspaceEntries: 'No workspace-specific directories configured.', removeWorkspace: 'Remove workspace configuration', confirmRemoveWorkspace: 'Confirm removal', confirmRemoveWorkspaceHelp: 'Remove this entry. If physical workspace aliases conflict, remaining entries may regain write access; review the remaining settings below.', remainingWorkspaces: 'Remaining workspaces and additional folders', noneRemaining: 'No remaining workspace entries.', unknownWorkspace: 'Invalid workspace entry', invalidWorkspaceConfig: 'Workspace configuration is invalid; repair it in the raw configuration.', duplicateWorkspace: 'The current workspace has duplicate entries; review and remove them individually below.', sectionTabs: 'Settings categories',
            writable: 'Global writable directories', detail: 'Applies in workspace-write mode. Windows shell support requires native verification.',
            label: 'Additional writable directories, one per line', hidden: 'Hidden files and directories', hiddenDetail: 'Block access to specified paths. Invalid paths block tool calls.',
            hiddenLabel: 'Hidden paths, one per line', protectNames: 'Protect sensitive filenames', protectNamesHelp: 'Block access to .env, private keys, and common credential files.',
            maskSecrets: 'Mask secrets in results', maskSecretsHelp: 'Mask recognized credentials and passwords in tool results.',
            windowsShell: 'Windows shell multiple folders (experimental)', windowsShellHelp: 'Off by default; creates persistent ACLs. Moved directories may retain write access. Not yet tested on Windows.',
            rules: 'Protection rules', rulesDetail: 'Settings apply to all sessions in the current profile.',
            rulePanel: 'Rule details', rulePanelHelp: 'Inspect and adjust each rule; explicitly hidden paths always take precedence over name exceptions.', ruleSearch: 'Search rules, patterns or IDs', ruleNames: 'Sensitive filenames', ruleDirs: 'Sensitive directory names', ruleAllows: 'Example filename exceptions', ruleHeuristics: 'Conservative wildcard checks', ruleMasks: 'Result masking rules', ruleToggle: 'Enable rule', ruleEnabled: 'enabled', ruleExclusions: 'Excluded pattern', ruleTotal: 'rules', ruleNone: 'No matching rules', ruleUnavailable: 'Rule catalog unavailable; update and restart the plugin.', ruleMasterOff: 'The master switch is off; these settings are retained.', exampleAllowHelp: 'Enabling an exception permits the example basename; disabling it restores name checks. Explicit hidden paths always win.', globHelp: 'With custom name rules, wildcard file selectors are conservatively blocked by default; custom-glob can be disabled separately. Explicit hidden-path checks remain active.',
            ruleCustom: 'Custom rules', ruleCustomHelp: 'One per line; filenames support at most one *, directory names are literal. Match IDs use zero-based row indices; shell text scans can be conservative.', extraNames: 'Additional filename patterns', extraDirs: 'Additional directory names', allowPaths: 'Name-rule path exceptions', allowPathsHelp: 'Absolute paths; directories include descendants. Only name rules are affected, never hidden paths; symlink targets must stay within the exception. Exception paths cannot contain . or .. segments; wildcard and .. inputs are not exempt.', maskPrefixes: 'Custom masking prefixes', maskPrefixesHelp: 'One “prefix:minimum suffix length” per line, e.g. demo_:16; letters, digits, _ and - only. Match IDs use zero-based row indices. Do not enter actual secrets.', invalidRule: 'Invalid rule format; check the input.', invalidStoredRules: 'Saved rules contain invalid or unverifiable entries; editing those lists replaces their original values.', invalidStoredOptions: 'Saved protection switches are invalid; adjust each affected switch and confirm the repair.', unknownRules: 'Unknown disabled rules: remove and save them, or tool calls will be conservatively denied.', removeUnknown: 'Remove unknown rule', policyConfirm: 'Confirm security rule changes; disabling rules or adding exceptions may reduce protection.', policyDisabled: 'Disabled', policyEnabled: 'Enabled', policyAllowEnabled: 'Exception enabled (allow)', policyAllowDisabled: 'Exception disabled (checks restored)', policyUpdated: 'Updated', confirmPolicySave: 'Confirm rule changes and save',
            pathHint: 'One absolute path per line', pathCount: 'paths', unsaved: 'Unsaved changes', synced: 'Settings synced', loading: 'Loading settings',
            limits: 'Path checks and masking are not isolation; shells, arbitrary programs, encoded content, images, and some result channels may bypass them.',
            invalid: 'Enter valid absolute paths; additional roots cannot be filesystem roots.', hiddenSpaces: 'Hidden paths cannot begin or end with whitespace.', hiddenRepairRequired: 'The saved list contains invalid entries or cannot currently be validated; explicitly confirm before replacing it.', confirmHiddenReplacement: 'Confirm replacement of hidden paths', hiddenReplacementConfirmed: 'Replacement confirmed; saving may change protection coverage.', hostUnknown: 'Cannot determine the host path format; reconnect before changing paths.', unsupportedWorkspace: 'Windows network or device workspaces do not support workspace-specific directories.', conflict: 'Settings changed elsewhere; reopen this page before saving.',
            refused: 'Settings were rejected or changed elsewhere', saved: 'Saved', failed: 'Save failed: ', saving: 'Saving…', save: 'Save',
            unavailable: 'Settings are unavailable', readonly: 'Settings are read-only',
          }))
          const t = scope.locale.bind(namespace)
          const form = scope.configForms.get('writable-directories')
          const descriptions = scope.configForms.describe()
          function Page() {
            React.useSyncExternalStore(listener => scope.locale.subscribe(listener), () => scope.locale.getSnapshot())
            React.useSyncExternalStore(listener => descriptions.subscribe(listener), () => descriptions.getSnapshot())
            const snapshot = React.useSyncExternalStore(
              listener => form.subscribe(listener),
              () => form.getSnapshot(),
            )
            const [draft, setDraft] = React.useState('')
            const [rootsDirty, setRootsDirty] = React.useState(false)
            const [hiddenDraft, setHiddenDraft] = React.useState('')
            const [hiddenDirty, setHiddenDirty] = React.useState(false)
            const [hiddenConfirmation, setHiddenConfirmation] = React.useState(null)
            const [protectNames, setProtectNames] = React.useState(true)
            const [maskSecrets, setMaskSecrets] = React.useState(true)
            const [optionDirty, setOptionDirty] = React.useState({})
            const [disabledNames, setDisabledNames] = React.useState([])
            const [disabledMasks, setDisabledMasks] = React.useState([])
            const [extraNames, setExtraNames] = React.useState('')
            const [extraDirs, setExtraDirs] = React.useState('')
            const [nameAllows, setNameAllows] = React.useState('')
            const [maskPrefixes, setMaskPrefixes] = React.useState('')
            const [ruleDirty, setRuleDirty] = React.useState({})
            const [ruleFilter, setRuleFilter] = React.useState('')
            const [policyConfirmation, setPolicyConfirmation] = React.useState(null)
            const [policySummary, setPolicySummary] = React.useState([])
            const [windowsShell, setWindowsShell] = React.useState(false)
            const [activeTab, setActiveTab] = React.useState('writable')
            const [dirty, setDirty] = React.useState(false)
            const [baseRevision, setBaseRevision] = React.useState(undefined)
            const [message, setMessage] = React.useState('')
            const [pending, setPending] = React.useState(false)
            const readHostStyle = () => hostPathStyle(scope, snapshot)
            const catalog = readRuleCatalog(scope, snapshot)
            const hiddenStyle = readHostStyle()
            const hiddenNeedsRepair = hiddenListNeedsRepair(snapshot.value?.hiddenPaths, hiddenStyle)
            const renderedConfirmationKey = hiddenReplacementKey(snapshot, hiddenDraft, hiddenStyle)
            const hiddenReplacementConfirmed = typeof renderedConfirmationKey === 'string' && hiddenConfirmation === renderedConfirmationKey
            React.useEffect(() => {
              if (snapshot.status !== 'ready' || dirty) return
              const roots = snapshot.value?.writableRoots
              setDraft(Array.isArray(roots) ? roots.join('\n') : '')
              setRootsDirty(false)
              const hidden = snapshot.value?.hiddenPaths
              setHiddenDraft(Array.isArray(hidden) ? hidden.join('\n') : '')
              setHiddenDirty(false)
              setHiddenConfirmation(null)
              setProtectNames(snapshot.value?.protectSensitiveNames !== false)
              setMaskSecrets(snapshot.value?.maskSecrets !== false)
              setOptionDirty({})
              const list = name => Array.isArray(snapshot.value?.[name]) ? snapshot.value[name] : []
              setDisabledNames([...list('disabledNameRuleIds')])
              setDisabledMasks([...list('disabledMaskRuleIds')])
              setExtraNames(list('extraNameRules').join('\n'))
              setExtraDirs(list('extraDirSegments').join('\n'))
              setNameAllows(list('nameAllowPaths').join('\n'))
              setMaskPrefixes(list('customMaskPrefixes').map(rule => rule && typeof rule.prefix === 'string' ? `${rule.prefix}:${rule.minSuffix}` : '').join('\n'))
              setRuleDirty({})
              setPolicyConfirmation(null)
              setWindowsShell(snapshot.value?.windowsShellExperimental === true)
              setBaseRevision(snapshot.revision)
            }, [snapshot, dirty])
            async function save(confirmedPolicy) {
              if (snapshot.revision !== baseRevision || !matchingDescriptor(scope, snapshot)) { setMessage(t('conflict')); return }
              const roots = [...new Set(draft.split(/\r?\n/).map(s => s.trim()).filter(Boolean))]
              const hiddenLines = hiddenDraft.split(/\r?\n/).filter(line => line.trim() !== '')
              const currentHostStyle = readHostStyle()
              const confirmationKey = hiddenReplacementKey(snapshot, hiddenDraft, currentHostStyle)
              if (hiddenDirty && hiddenListNeedsRepair(snapshot.value?.hiddenPaths, currentHostStyle) && (typeof confirmationKey !== 'string' || hiddenConfirmation !== confirmationKey)) { setActiveTab('hidden'); setMessage(t('hiddenRepairRequired')); return }
              if (hiddenDirty && hiddenLines.some(line => line !== line.trim())) {
                setActiveTab('hidden')
                setMessage(t('hiddenSpaces'))
                return
              }
              const hidden = [...new Set(hiddenLines)]
              const needsStyle = (rootsDirty && roots.length > 0) || (hiddenDirty && hidden.length > 0)
              const style = needsStyle ? currentHostStyle : undefined
              if (needsStyle && !style) { setActiveTab(rootsDirty && roots.length ? 'writable' : 'hidden'); setMessage(t('hostUnknown')); return }
              if (rootsDirty && roots.some(path => !validNonRootPath(path, style))) { setActiveTab('writable'); setMessage(t('invalid')); return }
              if (hiddenDirty && hidden.some(path => !validHiddenPath(path, style))) { setActiveTab('hidden'); setMessage(t('invalid')); return }
              const nameLines = ruleLines(extraNames), dirLines = ruleLines(extraDirs), allowLines = ruleLines(nameAllows), prefixLines = ruleLines(maskPrefixes)
              const prefixes = prefixLines.map(parseMaskPrefix)
              const ruleChanges = Object.values(ruleDirty).some(Boolean)
              const policyChanged = ruleChanges || Object.values(optionDirty).some(Boolean)
              if (policyChanged && !catalog) { setActiveTab('rules'); setMessage(t('ruleUnavailable')); return }
              const knownNames = new Set(catalog ? [...catalog.names, ...catalog.directories, ...catalog.allows, ...catalog.heuristics].map(rule => rule.id) : [])
              const knownMasks = new Set(catalog ? catalog.masks.map(rule => rule.id) : [])
              if ((ruleDirty.disabledNameRuleIds && (disabledNames.length > 128 || disabledNames.some(id => !knownNames.has(id)))) ||
                  (ruleDirty.disabledMaskRuleIds && (disabledMasks.length > 128 || disabledMasks.some(id => !knownMasks.has(id)))) ||
                  (ruleDirty.extraNameRules && (nameLines.length > 64 || nameLines.some(rule => !validExtraName(rule)))) ||
                  (ruleDirty.extraDirSegments && (dirLines.length > 64 || dirLines.some(rule => !validExtraDir(rule)))) ||
                  (ruleDirty.customMaskPrefixes && (prefixLines.length > 32 || prefixes.some(rule => !rule)))) { setActiveTab('rules'); setMessage(t('invalidRule')); return }
              if (ruleDirty.nameAllowPaths && allowLines.length && !currentHostStyle) { setActiveTab('rules'); setMessage(t('hostUnknown')); return }
              if (ruleDirty.nameAllowPaths && (allowLines.length > 64 || allowLines.some(path => /(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(path) || !validHiddenPath(path, currentHostStyle) || !validNonRootPath(path, currentHostStyle)))) { setActiveTab('rules'); setMessage(t('invalidRule')); return }
              const changes = []
              if (optionDirty.protectSensitiveNames) changes.push({ op: 'set', path: ['protectSensitiveNames'], value: protectNames })
              if (optionDirty.maskSecrets) changes.push({ op: 'set', path: ['maskSecrets'], value: maskSecrets })
              if (optionDirty.windowsShellExperimental) changes.push({ op: 'set', path: ['windowsShellExperimental'], value: windowsShell })
              if (rootsDirty) changes.push({ op: 'set', path: ['writableRoots'], value: roots })
              if (hiddenDirty) changes.push({ op: 'set', path: ['hiddenPaths'], value: hidden })
              for (const [field, value] of Object.entries({ disabledNameRuleIds: disabledNames, disabledMaskRuleIds: disabledMasks, extraNameRules: nameLines, extraDirSegments: dirLines, nameAllowPaths: allowLines, customMaskPrefixes: prefixes })) {
                if (ruleDirty[field]) changes.push({ op: 'set', path: [field], value })
              }
              const policyKey = JSON.stringify([snapshot.revision, snapshot.value, changes])
              if (policyChanged && confirmedPolicy !== policyKey) {
                const summary = []
                const summarizeIds = (field, current) => {
                  if (!ruleDirty[field]) return
                  const before = Array.isArray(snapshot.value?.[field]) ? snapshot.value[field] : []
                  const disabled = current.filter(id => !before.includes(id))
                  const enabled = before.filter(id => !current.includes(id))
                  const describe = (items, ordinary, exception) => {
                    const normal = items.filter(id => typeof id !== 'string' || !id.startsWith('allow:'))
                    const allows = items.filter(id => typeof id === 'string' && id.startsWith('allow:'))
                    if (normal.length) summary.push(`${t(ordinary)}: ${normal.join(', ')}`)
                    if (allows.length) summary.push(`${t(exception)}: ${allows.join(', ')}`)
                  }
                  describe(disabled, 'policyDisabled', 'policyAllowDisabled')
                  describe(enabled, 'policyEnabled', 'policyAllowEnabled')
                }
                summarizeIds('disabledNameRuleIds', disabledNames)
                summarizeIds('disabledMaskRuleIds', disabledMasks)
                for (const [field, label, values] of [['extraNameRules', 'extraNames', nameLines], ['extraDirSegments', 'extraDirs', dirLines], ['nameAllowPaths', 'allowPaths', allowLines], ['customMaskPrefixes', 'maskPrefixes', prefixLines]]) {
                  if (ruleDirty[field]) summary.push(`${t('policyUpdated')} ${t(label)}: ${values.length}`)
                }
                const repairs = invalidRuleFields.filter(([field]) => ruleDirty[field]).map(([, label]) => t(label))
                if (repairs.length) summary.push(`${t('invalidStoredRules')} ${repairs.join(', ')}`)
                const optionRepairs = invalidOptionFields.filter(([field]) => optionDirty[field]).map(([, label]) => t(label))
                if (optionRepairs.length) summary.push(`${t('invalidStoredOptions')} ${optionRepairs.join(', ')}`)
                if (optionDirty.protectSensitiveNames) summary.push(`${protectNames ? t('policyEnabled') : t('policyDisabled')}: ${t('protectNames')}`)
                if (optionDirty.maskSecrets) summary.push(`${maskSecrets ? t('policyEnabled') : t('policyDisabled')}: ${t('maskSecrets')}`)
                if (optionDirty.windowsShellExperimental) {
                  summary.push(`${windowsShell ? t('policyEnabled') : t('policyDisabled')}: ${t('windowsShell')}`)
                  if (windowsShell) summary.push(t('windowsShellHelp'))
                }
                if (rootsDirty) summary.push(`${t('policyUpdated')} ${t('writable')}: ${roots.length}`)
                if (hiddenDirty) summary.push(`${t('policyUpdated')} ${t('hidden')}: ${hidden.length}`)
                setPolicySummary(summary); setPolicyConfirmation(policyKey); setMessage(t('policyConfirm')); return
              }
              setPending(true)
              setMessage('')
              try {
                const ok = await form.mutate(changes, baseRevision)
                if (!ok) throw new Error(t('refused'))
                setRootsDirty(false)
                setHiddenDirty(false)
                setOptionDirty({})
                setRuleDirty({})
                setPolicyConfirmation(null)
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
            const editable = ready && snapshot.writable && !pending
            const option = (checked, setChecked, title, help, field) => h('label', { className: 'writable-dirs-option' },
              h('span', { className: 'writable-dirs-option-copy' },
                h('span', { className: 'writable-dirs-option-title' }, t(title)),
                h('span', { className: 'writable-dirs-option-help' }, t(help))),
              h('input', { className: 'writable-dirs-switch', type: 'checkbox', checked, disabled: !editable,
                onChange: event => { setChecked(event.target.checked); setOptionDirty(previous => ({ ...previous, [field]: true })); setPolicyConfirmation(null); setDirty(true); setMessage('') } }))
            const markRule = field => { setRuleDirty(previous => ({ ...previous, [field]: true })); setPolicyConfirmation(null); setDirty(true); setMessage('') }
            const toggleRule = (rule, mask, checked) => {
              const set = mask ? setDisabledMasks : setDisabledNames
              set(previous => checked ? previous.filter(id => id !== rule.id) : [...new Set([...previous, rule.id])])
              markRule(mask ? 'disabledMaskRuleIds' : 'disabledNameRuleIds')
            }
            const ruleGroup = (title, rules, mask = false, help = '') => {
              const disabled = mask ? disabledMasks : disabledNames
              const query = ruleFilter.trim().toLowerCase()
              const visible = rules.filter(rule => !query || `${rule.id} ${rule.match} ${rule.reason ?? ''}`.toLowerCase().includes(query))
              return h('details', { className: 'writable-dirs-rule-group', key: title },
                h('summary', null, h('span', null, t(title)), h('span', { className: 'writable-dirs-rule-count' }, `${rules.filter(rule => !disabled.includes(rule.id)).length}/${rules.length} ${t('ruleEnabled')}`)),
                help ? h('p', { className: 'writable-dirs-rule-help' }, t(help)) : null,
                h('div', { className: 'writable-dirs-rule-list' }, visible.length ? visible.map(rule => h('label', { className: 'writable-dirs-rule', key: rule.id },
                  h('span', { className: 'writable-dirs-rule-copy' }, h('code', { className: 'writable-dirs-rule-code' }, rule.match), h('span', { className: 'writable-dirs-rule-id' }, rule.id, rule.reason ? ` · ${rule.reason}` : ''), rule.exclusions ? h('span', { className: 'writable-dirs-rule-id' }, `${t('ruleExclusions')}: ${rule.exclusions}`) : null),
                  h('input', { className: 'writable-dirs-switch', type: 'checkbox', checked: !disabled.includes(rule.id), disabled: !editable, 'aria-label': `${t('ruleToggle')}: ${rule.id}`, onChange: event => toggleRule(rule, mask, event.target.checked) }))) : h('div', { className: 'writable-dirs-rule-empty' }, t('ruleNone'))))
            }
            const ruleEditor = (label, help, field, value, setValue, placeholder) => {
              const id = `writable-rule-${field}`
              return h('div', null, h('label', { htmlFor: id }, t(label)), h('p', { className: 'writable-dirs-rule-help', id: `${id}-help` }, t(help)), h('textarea', { id, 'aria-label': t(label), 'aria-describedby': `${id}-help`, value, disabled: !editable || !catalog, spellCheck: false, placeholder, onChange: event => { setValue(event.target.value); markRule(field) } }))
            }
            const unknownRules = (list, known, set, field) => list.map((id, index) => ({ id, index })).filter(row => !known.has(row.id)).map(row => h('div', { className: 'writable-dirs-rule', key: `${field}:${row.index}` },
              h('code', { className: 'writable-dirs-rule-code' }, String(row.id)), h('button', { className: 'writable-dirs-action', type: 'button', disabled: !editable, 'aria-label': `${t('removeUnknown')}: ${String(row.id)}`, onClick: () => { set(previous => previous.filter((_, index) => index !== row.index)); markRule(field) } }, t('removeUnknown'))))
            const invalidOptionFields = [['protectSensitiveNames', 'protectNames'], ['maskSecrets', 'maskSecrets'], ['windowsShellExperimental', 'windowsShell']].filter(([field]) => snapshot.value?.[field] !== undefined && typeof snapshot.value[field] !== 'boolean')
            const optionWarning = fields => {
              const invalid = invalidOptionFields.filter(([field]) => fields.includes(field))
              return invalid.length ? h('p', { className: 'writable-dirs-rule-help', role: 'alert' }, `${t('invalidStoredOptions')} ${invalid.map(([, label]) => t(label)).join(', ')}`) : null
            }
            const knownNameIds = new Set(catalog ? [...catalog.names, ...catalog.directories, ...catalog.allows, ...catalog.heuristics].map(rule => rule.id) : [])
            const knownMaskIds = new Set(catalog ? catalog.masks.map(rule => rule.id) : [])
            const unknown = catalog ? [...unknownRules(disabledNames, knownNameIds, setDisabledNames, 'disabledNameRuleIds'), ...unknownRules(disabledMasks, knownMaskIds, setDisabledMasks, 'disabledMaskRuleIds')] : []
            const invalidRuleFields = catalog ? [
              ['disabledNameRuleIds', 'ruleNames', 128, value => knownNameIds.has(value)],
              ['disabledMaskRuleIds', 'ruleMasks', 128, value => knownMaskIds.has(value)],
              ['extraNameRules', 'extraNames', 64, validExtraName],
              ['extraDirSegments', 'extraDirs', 64, validExtraDir],
              ['nameAllowPaths', 'allowPaths', 64, value => typeof value === 'string' && !/(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(value) && !!hiddenStyle && validHiddenPath(value, hiddenStyle) && validNonRootPath(value, hiddenStyle)],
              ['customMaskPrefixes', 'maskPrefixes', 32, value => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => key === 'prefix' || key === 'minSuffix') && typeof value.prefix === 'string' && typeof value.minSuffix === 'number' && !!parseMaskPrefix(`${value.prefix}:${value.minSuffix}`)],
            ].filter(([field, , maximum, valid]) => {
              const value = snapshot.value?.[field]
              return value !== undefined && (!Array.isArray(value) || value.length > maximum || value.some(item => !valid(item)))
            }) : []
            const tabs = ['writable', 'hidden', 'rules']
            const tabKeyDown = (event, index) => {
              const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
              if (next < 0) return
              event.preventDefault()
              setActiveTab(tabs[next])
              event.currentTarget.parentElement?.querySelector(`[data-writable-tab="${tabs[next]}"]`)?.focus()
            }
            return h('section', { className: 'writable-dirs' },
              h('style', null, styles),
              h('div', { className: 'writable-dirs-tabs', role: 'tablist', 'aria-label': t('sectionTabs') }, tabs.map((tab, index) => h('button', { key: tab, className: 'writable-dirs-tab', type: 'button', role: 'tab', id: `writable-tab-${tab}`, 'data-writable-tab': tab, 'aria-controls': `writable-panel-${tab}`, 'aria-selected': activeTab === tab, tabIndex: activeTab === tab ? 0 : -1, onClick: () => setActiveTab(tab), onKeyDown: event => tabKeyDown(event, index) }, t(tab)))),
              h('div', { role: 'tabpanel', id: 'writable-panel-writable', 'aria-labelledby': 'writable-tab-writable', hidden: activeTab !== 'writable' },
                h('section', { className: 'writable-dirs-card', 'aria-labelledby': 'writable-dirs-write-title' },
                  h('div', { className: 'writable-dirs-card-heading' },
                    h('span', { className: 'writable-dirs-icon' }, icon('folder')),
                    h('div', { className: 'writable-dirs-card-copy' },
                      h('h3', { id: 'writable-dirs-write-title' }, t('writable')),
                      h('p', { className: 'writable-dirs-description', id: 'writable-dirs-write-help' }, t('detail')))),
                  h('textarea', {
                    'aria-label': t('label'), 'aria-describedby': 'writable-dirs-write-help', value: draft, disabled: !editable,
                    spellCheck: false, placeholder: '/path/to/shared-directory',
                    onChange: event => { setDraft(event.target.value); setRootsDirty(true); setPolicyConfirmation(null); setDirty(true); setMessage('') },
                  }), fieldFooter(draft)),
                h('section', { className: 'writable-dirs-card writable-dirs-rules' },
                  optionWarning(['windowsShellExperimental']),
                  option(windowsShell, setWindowsShell, 'windowsShell', 'windowsShellHelp', 'windowsShellExperimental'))),
              h('div', { role: 'tabpanel', id: 'writable-panel-hidden', 'aria-labelledby': 'writable-tab-hidden', hidden: activeTab !== 'hidden' },
                h('section', { className: 'writable-dirs-card', 'aria-labelledby': 'writable-dirs-hidden-title' },
                  h('div', { className: 'writable-dirs-card-heading' },
                    h('span', { className: 'writable-dirs-icon' }, icon('eye')),
                    h('div', { className: 'writable-dirs-card-copy' },
                      h('h3', { id: 'writable-dirs-hidden-title' }, t('hidden')),
                      h('p', { className: 'writable-dirs-description', id: 'writable-dirs-hidden-help' }, t('hiddenDetail')))),
                  h('textarea', {
                    'aria-label': t('hiddenLabel'), 'aria-describedby': 'writable-dirs-hidden-help', value: hiddenDraft, disabled: !editable,
                    spellCheck: false, placeholder: '/path/to/private-file-or-directory',
                    onChange: event => { setHiddenDraft(event.target.value); setHiddenConfirmation(null); setHiddenDirty(true); setPolicyConfirmation(null); setDirty(true); setMessage('') },
                  }), fieldFooter(hiddenDraft),
                  hiddenNeedsRepair ? h('div', { role: 'alert' },
                    h('p', { className: 'writable-dirs-description' }, t(hiddenReplacementConfirmed ? 'hiddenReplacementConfirmed' : 'hiddenRepairRequired')),
                    h('button', { className: 'writable-dirs-action', type: 'button', disabled: !ready || !snapshot.writable || pending || hiddenReplacementConfirmed, onClick: () => { const key = hiddenReplacementKey(snapshot, hiddenDraft, readHostStyle()); if (typeof key !== 'string') { setMessage(t('hiddenRepairRequired')); return }; setHiddenConfirmation(key); setHiddenDirty(true); setPolicyConfirmation(null); setDirty(true); setMessage('') } }, t('confirmHiddenReplacement'))) : null)),
              h('div', { role: 'tabpanel', id: 'writable-panel-rules', 'aria-labelledby': 'writable-tab-rules', hidden: activeTab !== 'rules' },
              h('section', { className: 'writable-dirs-card writable-dirs-rules', 'aria-labelledby': 'writable-dirs-rules-title' },
                h('div', { className: 'writable-dirs-card-heading' },
                  h('span', { className: 'writable-dirs-icon' }, icon('lock')),
                  h('div', { className: 'writable-dirs-card-copy' },
                    h('h3', { id: 'writable-dirs-rules-title' }, t('rules')),
                    h('p', { className: 'writable-dirs-description' }, t('rulesDetail')))),
                optionWarning(['protectSensitiveNames', 'maskSecrets']),
                option(protectNames, setProtectNames, 'protectNames', 'protectNamesHelp', 'protectSensitiveNames'),
                option(maskSecrets, setMaskSecrets, 'maskSecrets', 'maskSecretsHelp', 'maskSecrets')),
              h('section', { className: 'writable-dirs-card writable-dirs-policy', 'aria-labelledby': 'writable-dirs-policy-title' },
                h('div', { className: 'writable-dirs-policy-head' },
                  h('div', { className: 'writable-dirs-card-heading' }, h('span', { className: 'writable-dirs-icon' }, icon('shield')), h('div', { className: 'writable-dirs-card-copy' }, h('h3', { id: 'writable-dirs-policy-title' }, t('rulePanel')), h('p', { className: 'writable-dirs-description' }, t('rulePanelHelp')))),
                  h('input', { className: 'writable-dirs-policy-search', type: 'text', 'aria-label': t('ruleSearch'), placeholder: t('ruleSearch'), value: ruleFilter, disabled: !catalog, onChange: event => setRuleFilter(event.target.value) })),
                catalog ? h(React.Fragment, null,
                  ruleGroup('ruleNames', catalog.names, false, protectNames ? '' : 'ruleMasterOff'),
                  ruleGroup('ruleDirs', catalog.directories, false, protectNames ? '' : 'ruleMasterOff'),
                  ruleGroup('ruleAllows', catalog.allows, false, 'exampleAllowHelp'),
                  ruleGroup('ruleHeuristics', catalog.heuristics, false, 'globHelp'),
                  ruleGroup('ruleMasks', catalog.masks, true, maskSecrets ? '' : 'ruleMasterOff'),
                  invalidRuleFields.length ? h('p', { className: 'writable-dirs-rule-help', role: 'alert' }, `${t('invalidStoredRules')} ${invalidRuleFields.map(([, label]) => t(label)).join(', ')}`) : null,
                  unknown.length ? h('div', { className: 'writable-dirs-confirm', role: 'alert' }, h('p', { className: 'writable-dirs-description' }, t('unknownRules')), unknown) : null,
                  h('details', { className: 'writable-dirs-rule-group' }, h('summary', null, h('span', null, t('ruleCustom'))),
                    h('div', { className: 'writable-dirs-rule-editor' },
                      ruleEditor('extraNames', 'ruleCustomHelp', 'extraNameRules', extraNames, setExtraNames, '*.secret'),
                      ruleEditor('extraDirs', 'ruleCustomHelp', 'extraDirSegments', extraDirs, setExtraDirs, 'private-data'),
                      ruleEditor('allowPaths', 'allowPathsHelp', 'nameAllowPaths', nameAllows, setNameAllows, '/path/to/example'),
                      ruleEditor('maskPrefixes', 'maskPrefixesHelp', 'customMaskPrefixes', maskPrefixes, setMaskPrefixes, 'demo_:16')))) : h('p', { className: 'writable-dirs-description' }, t('ruleUnavailable')))),
              policyConfirmation ? h('div', { className: 'writable-dirs-confirm', role: 'alert' }, h('p', { className: 'writable-dirs-description' }, t('policyConfirm')), h('ul', { className: 'writable-dirs-rule-help' }, policySummary.map((item, index) => h('li', { key: index }, item))), h('button', { className: 'writable-dirs-action', type: 'button', disabled: !editable, onClick: () => void save(policyConfirmation) }, t('confirmPolicySave'))) : null,
              h('div', { className: 'writable-dirs-notice' }, icon('alert'), h('span', null, t('limits'))),
              h('footer', { className: 'writable-dirs-footer' },
                h('span', { className: 'writable-dirs-status', role: 'status' }, message || (!ready ? t('unavailable') : !snapshot.writable ? t('readonly') : dirty ? t('unsaved') : '')),
                h('button', { className: 'writable-dirs-save', type: 'button', disabled: !ready || !snapshot.writable || !dirty || pending, onClick: () => void save() }, pending ? t('saving') : t('save'))),
            )
          }
          function WorkspaceFolders(props) {
            React.useSyncExternalStore(listener => scope.locale.subscribe(listener), () => scope.locale.getSnapshot())
            React.useSyncExternalStore(listener => descriptions.subscribe(listener), () => descriptions.getSnapshot())
            const snapshot = React.useSyncExternalStore(listener => form.subscribe(listener), () => form.getSnapshot())
            const identity = props.useSessions(state => {
              const active = Object.values(state.byId || {}).filter(row => row?.retainedBy?.mainView > 0)
              return active.length === 1 && typeof active[0].id === 'string' && typeof active[0].cwd === 'string' ? JSON.stringify([active[0].id, active[0].cwd]) : ''
            })
            const workspace = identity ? JSON.parse(identity)[1] : ''
            const current = React.useRef(identity)
            const pickerEpoch = React.useRef(0)
            if (current.current !== identity) { current.current = identity; pickerEpoch.current++ }
            const [open, setOpen] = React.useState(false)
            const [pinned, setPinned] = React.useState('')
            const [pinnedIdentity, setPinnedIdentity] = React.useState('')
            const [candidate, setCandidate] = React.useState(null)
            const [removal, setRemoval] = React.useState(null)
            const [manual, setManual] = React.useState(false)
            const [message, setMessage] = React.useState('')
            const [pending, setPending] = React.useState(false)
            const dialog = React.useRef(null)
            const trigger = React.useRef(null)
            const removalNotice = React.useRef(null)
            const style = hostPathStyle(scope, snapshot)
            const unsupportedWorkspace = style === 'win32' && !!workspace && !/^[a-z]:[\\/]/i.test(workspace)
            const key = path => pathKey(path, style)
            const entriesValid = snapshot.value?.workspaceRoots === undefined || Array.isArray(snapshot.value.workspaceRoots)
            const entries = Array.isArray(snapshot.value?.workspaceRoots) ? snapshot.value.workspaceRoots : []
            const matches = pinned ? entries.filter(row => row && typeof row.workspace === 'string' && key(row.workspace) === key(pinned)) : []
            const roots = matches.length === 1 && Array.isArray(matches[0].roots) ? matches[0].roots : []
            const canManage = open && !!style && entriesValid && identity === pinnedIdentity && snapshot.status === 'ready' && snapshot.writable && !pending
            const canEdit = canManage && !!pinned && !unsupportedWorkspace
            const ready = canEdit && matches.length <= 1
            React.useEffect(() => { if (open) dialog.current?.focus() }, [open])
            React.useEffect(() => { if (removal) removalNotice.current?.focus() }, [removal])
            const cancelAdd = () => { pickerEpoch.current++; setCandidate(null); setManual(false); setMessage(''); dialog.current?.focus() }
            const closeDialog = () => { pickerEpoch.current++; setOpen(false); setCandidate(null); setRemoval(null); setManual(false); setMessage(''); trigger.current?.focus() }
            function onKeyDown(event) {
              if (event.key === 'Escape') { event.preventDefault(); if (removal !== null) { setRemoval(null); dialog.current?.focus() } else if (candidate !== null || manual) cancelAdd(); else closeDialog(); return }
              if (event.key !== 'Tab') return
              const controls = [...(dialog.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), summary') || [])].filter(control => control.getClientRects().length > 0)
              if (!controls.length) { event.preventDefault(); dialog.current?.focus(); return }
              if (!dialog.current?.contains(document.activeElement)) { event.preventDefault(); controls[0].focus(); return }
              const first = controls[0], last = controls[controls.length - 1]
              if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus() }
              else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
            }
            async function change(nextRoots) {
              if (!ready || current.current !== pinnedIdentity) { setMessage(t('workspaceChanged')); return }
              if (nextRoots.length === 0 && matches.length === 1) { requestRemoval(entries.indexOf(matches[0])); return }
              const revision = snapshot.revision
              const next = entries.filter(row => !(row && typeof row.workspace === 'string' && key(row.workspace) === key(pinned)))
              if (nextRoots.length) next.push({ workspace: pinned, roots: nextRoots })
              setPending(true); setRemoval(null); setMessage('')
              try {
                if (!await form.mutate([{ op: 'set', path: ['workspaceRoots'], value: next }], revision)) throw new Error(t('refused'))
                setCandidate(null); setManual(false)
              } catch (error) { setMessage(`${t('failed')}${error instanceof Error ? error.message : String(error)}`) }
              finally { setPending(false) }
            }
            const workspaceLabel = (row, index) => typeof row?.workspace === 'string' && row.workspace ? row.workspace : `${t('unknownWorkspace')} ${index + 1}`
            function requestRemoval(index) {
              if (!canManage || current.current !== pinnedIdentity || !matchingDescriptor(scope, snapshot) || !Number.isInteger(index) || index < 0 || index >= entries.length) { setMessage(t('conflict')); return }
              try { setRemoval({ index, revision: snapshot.revision, row: JSON.stringify(entries[index]), label: workspaceLabel(entries[index], index), identity: pinnedIdentity }); setMessage('') }
              catch { setMessage(t('refused')) }
            }
            async function removeStoredWorkspace() {
              if (!removal || !canManage || current.current !== removal.identity || identity !== removal.identity || snapshot.revision !== removal.revision || !matchingDescriptor(scope, snapshot)) { setRemoval(null); setMessage(t('conflict')); dialog.current?.focus(); return }
              try {
                if (JSON.stringify(entries[removal.index]) !== removal.row) throw new Error(t('conflict'))
                const next = entries.filter((_, index) => index !== removal.index)
                setPending(true); setMessage('')
                if (!await form.mutate([{ op: 'set', path: ['workspaceRoots'], value: next }], removal.revision)) throw new Error(t('refused'))
                setRemoval(null); dialog.current?.focus()
              } catch (error) { setMessage(`${t('failed')}${error instanceof Error ? error.message : String(error)}`) }
              finally { setPending(false) }
            }
            async function pick() {
              const startIdentity = pinnedIdentity
              const epoch = ++pickerEpoch.current
              try {
                const picker = scope.get('uiWorkspace')
                if (!picker?.pickDirectory) { setManual(true); return }
                const selected = await picker.pickDirectory()
                if (epoch !== pickerEpoch.current) return
                if (current.current !== startIdentity) { setMessage(t('workspaceChanged')); return }
                if (selected) setCandidate(selected)
              } catch { if (epoch === pickerEpoch.current && current.current === startIdentity) setManual(true) }
            }
            function add() {
              const path = (candidate || '').trim()
              if (!validNonRootPath(path, style)) { setMessage(t('invalid')); return }
              if (roots.some(root => typeof root === 'string' && key(root) === key(path))) { setMessage(t('duplicate')); return }
              void change([...roots, path])
            }
            return h(React.Fragment, null,
              h('style', null, styles),
              h('button', { ref: trigger, className: 'wd-launch', type: 'button', 'aria-label': t('folderAction'), 'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: () => { pickerEpoch.current++; setPinned(workspace); setPinnedIdentity(identity); setRemoval(null); setMessage(''); setOpen(true) } }, icon('folder'), props.wide === false ? null : h('span', null, t('folderAction'))),
              !open ? null : h('div', { className: 'wd-overlay' }, h('div', { className: 'wd-dialog', ref: dialog, role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'wd-title', tabIndex: -1, onKeyDown },
                h('div', { className: 'wd-header' }, h('h2', { id: 'wd-title' }, t('folderAction')), h('button', { type: 'button', onClick: closeDialog, 'aria-label': t('close') }, '×')),
                !pinned ? h('p', { className: 'wd-label' }, t('noSession')) : h(React.Fragment, null,
                  h('div', { className: 'wd-label' }, t('primaryRoot')),
                  h('div', { className: 'wd-row' }, icon('folder'), h('span', { className: 'wd-path' }, pinned)),
                  h('div', { className: 'wd-label' }, t('extraRoots')),
                  roots.length ? roots.map((root, i) => h('div', { className: 'wd-row', key: `${root}:${i}` }, icon('folder'), h('span', { className: 'wd-path' }, root), h('button', { type: 'button', disabled: !ready, onClick: () => void change(roots.filter((_, index) => index !== i)) }, t('remove')))) : h('p', { className: 'wd-note' }, t('noRoots')),
                  h('p', { className: 'wd-note' }, t('configured')),
                  h('div', { className: 'wd-footer' }, h('button', { type: 'button', disabled: !ready, onClick: () => void pick() }, `+ ${t('addFolder')}`), h('button', { type: 'button', disabled: !ready, onClick: () => { pickerEpoch.current++; setManual(true); setCandidate('') } }, t('manualAdd'))),
                  manual || candidate !== null ? h('div', null, h('input', { value: candidate || '', 'aria-label': t('pathPlaceholder'), placeholder: t('pathPlaceholder'), onChange: event => setCandidate(event.target.value) }), h('p', { className: 'wd-note' }, t('confirmGrant')), h('div', { className: 'wd-footer' }, h('button', { type: 'button', disabled: !ready, onClick: add }, t('confirmAdd')), h('button', { type: 'button', onClick: cancelAdd }, t('cancel')))) : null),
                h('details', { className: 'wd-workspaces' }, h('summary', null, t('workspaces')),
                  entries.length ? entries.map((row, index) => h('div', { className: 'wd-row', key: index },
                    h('span', { className: 'wd-path' }, workspaceLabel(row, index), h('small', { className: 'wd-workspace-roots' }, Array.isArray(row?.roots) ? row.roots.filter(root => typeof root === 'string').join('\n') : '')),
                    h('button', { type: 'button', disabled: !canManage, 'aria-label': `${t('removeWorkspace')}: ${workspaceLabel(row, index)}`, onClick: () => requestRemoval(index) }, t('removeWorkspace')))) : h('p', { className: 'wd-note' }, t('noWorkspaceEntries'))),
                  removal ? h('div', { className: 'wd-workspace-confirm', role: 'alert', ref: removalNotice, tabIndex: -1 },
                    h('p', { className: 'wd-note' }, t('confirmRemoveWorkspaceHelp')), h('p', { className: 'wd-path' }, removal.label),
                    h('p', { className: 'wd-label' }, t('remainingWorkspaces')),
                    entries.length > 1 ? entries.map((row, index) => index === removal.index ? null : h('div', { className: 'wd-path', key: index }, workspaceLabel(row, index), h('small', { className: 'wd-workspace-roots' }, Array.isArray(row?.roots) ? row.roots.filter(root => typeof root === 'string').join('\n') : ''))) : h('p', { className: 'wd-note' }, t('noneRemaining')),
                    h('div', { className: 'wd-footer' }, h('button', { type: 'button', disabled: !canManage, onClick: () => void removeStoredWorkspace() }, t('confirmRemoveWorkspace')), h('button', { type: 'button', onClick: () => { setRemoval(null); dialog.current?.focus() } }, t('cancel')))) : null,
                h('p', { className: 'wd-error', role: 'status' }, message || (!entriesValid ? t('invalidWorkspaceConfig') : pinned && identity !== pinnedIdentity ? t('workspaceChanged') : !style ? t('hostUnknown') : pinned && unsupportedWorkspace ? t('unsupportedWorkspace') : matches.length > 1 ? t('duplicateWorkspace') : '')))))
          }
          scope.inject(['uiSession'], sessionScope => {
            sessionScope.slots.inject('sidebar.footer.action', () => sessionScope.slots.register({ name: 'sidebar.footer.action', id: 'writable-workspace-folders', order: 50, label: () => t('folderAction') }, WorkspaceFolders))
          })
          scope.slots.inject('settings.section', () => scope.slots.register({
            name: 'settings.section', id: 'writable-directories', order: 26, label: () => t('title'),
          }, Page))
        })
      },
    }
  },
})
