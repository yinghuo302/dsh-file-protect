# DSH 额外可写目录

在 `workspace-write` 模式下为 DSH 增加用户指定的可写目录，并可配置隐藏路径和工具结果中的密钥掩码。默认没有额外可写目录；常见敏感文件名防护与密钥掩码默认开启。插件参考 [dsh-extra-paths](https://github.com/0x7a76/dsh-extra-paths)、[dsh-hidden-paths](https://github.com/Gabrip780/dsh-hidden-paths) 和 [secret-guard](https://github.com/JohnXu22786/secret-guard)，相关许可见 [LICENSE](./LICENSE)、[隐藏路径规则许可](./vendor/HIDDEN-PATHS-LICENSE)、[密钥掩码参考许可](./vendor/SECRET-GUARD-LICENSE) 和 [多根工作区许可](./vendor/MULTI-ROOT-WORKSPACE-LICENSE)。

## 安装

插件自身是已提交的 JavaScript，不需要构建；它使用 DSH 0.2.0-rc.2 自带的 sandbox provider，清单中的 optional peer 只避免包管理器重复安装宿主依赖，并不表示可以缺少沙箱。可以在 DSH 插件管理器输入 `github:yinghuo302/dsh-file-protect`，或用 `dsh plugin --profile web add github:yinghuo302/dsh-file-protect` 安装 GitHub 默认分支；指定测试分支时使用 `github:yinghuo302/dsh-file-protect#feat/workspace-writable-roots`。安装后若设置页未更新，请重启 DSH 并刷新页面。安装失败应查看具体错误，不能仅凭通用的构建提示判断原因。

## 使用

在 DSH 设置中打开 **文件访问与密钥保护**：设置分为「全局可写目录」「隐藏的文件与目录」「防护规则」三个标签页；Windows Shell 多目录开关位于全局可写目录页。各页共用草稿与保存操作，切换标签不会丢失未保存的修改。全局可写目录应用于该配置档案的所有工作区。

工作区附加目录只在侧栏底部 **工作区目录** 入口管理：打开目标工作区会话后可添加或移除该工作区的附加目录；展开「管理全部工作区配置」可以确认移除不再需要的配置，即使没有活动会话也能清理；如果物理路径别名冲突因此解除，其余工作区的附加目录可能重新获得写入权限，确认前请核对显示的剩余配置。全局和对应工作区的目录合并生效，同一主路径的会话共享配置，父子工作区不会继承；移动工作区后须更新配置。Windows 上若多条路径指向同一物理工作区，工作区级授权会暂时拒绝生效，可通过侧栏手动识别并移除重复项，界面不会自动判断物理别名。无会话调用使用 DSH 配置的默认工作区。旧版全局配置保留。仅已存在的物理附加目录生效；根目录、相对路径、符号链接路径及不存在的路径不会获得授权。目录及其子目录均可写，只应添加信任的路径。

工作区关联和 Windows runner 适配借鉴 [multi-root-workspace](https://github.com/cherrchen/dsh-plugin-multi-root-workspace)；本插件没有实现其 Registry、Files 浏览和单目录访问级别，与该插件同时启用的兼容性未经验证。

- 只在 `workspace-write` 生效，`read-only` 不会因此获得写权限。
- **Linux**：文件工具 `write`、`edit` 和 bwrap / Landlock 受限 shell 支持额外目录。已在 Linux 的运行中 DSH 测试文件工具及 shell。
- **macOS**：文件工具与 Seatbelt 受限 shell 的授权逻辑已实现，但尚未在 macOS 上实测。
- **Windows（实验性，默认关闭）**：在设置中开启“Windows Shell 多目录（实验性）”后，才尝试适配 DSH 0.2.0-rc.2 的 Windows ACL 多根 runner。尚未在 Windows 实机验证，不能保证 Shell 写入和隔离生效。工作区级配置只支持本地盘符工作区，不支持 UNC 或设备工作区；Shell 多目录也不支持 UNC 或设备附加路径，文件工具对网络路径的行为未经验证。不能可靠识别映射网络盘，请勿配置网络盘。未知 runner 会报错并拒绝启动。沿用原项目的固定目录集合 SID 和持久 ACL；目录移动后旧位置的对象可能保留授权，重建同一路径并再次使用相同目录集合时，旧对象可能仍可写。ACL 修改还可能留下拒绝删除规则或其他权限变化，路径替换存在竞态。务必先在可恢复的测试目录验证，避免用于敏感或重要目录。
- **Windows 大小写敏感目录限制**：为兼容原项目，工作区匹配、部分文件路径判断和根集合 SID 会折叠大小写；如果相关路径的父目录启用了区分大小写（例如部分 WSL/NTFS 目录），仅大小写不同的物理目录可能被当作同一工作区或共享 ACL 能力，从而获得非预期的附加写权限。此限制也影响文件工具扩展授权，不仅是实验性 Shell。请勿在此类目录或其子目录使用本插件的附加写权限，也不要依赖它隔离这些目录；关闭开关不会自动移除旧 ACL。相关 Windows 行为可参阅 [Microsoft 文档](https://learn.microsoft.com/en-us/windows/wsl/case-sensitivity)。
- Shell 沙箱参考原项目替换内置 `sandbox` provider；通过 `ctx.sandbox` 和 `ctx.get('sandbox')` 读取同一新 provider 均适用目录设置。替换前缓存的旧 provider、已启动进程、独立隔离作用域的其他 provider 和直接启动进程不受保证。与其他替换 sandbox 的插件同时启用未经验证。
- 替换仅支持 DSH 0.2.0-rc.2 默认 `@deepseek-ai/dsh-sandbox-local`，且依赖 profile 的 `configEditor`。若旧 `sandbox` 有自定义配置、被重新启用、缺失或不是该 provider，会拒绝启动替代 provider 而不是静默改变原有隔离；在这种情况下 Shell 可能不可用。禁用或卸载整个 bundle 后应检查内置 provider 已恢复。
- 文件工具仍通过版本敏感的 Cordis `internal/get` 包装；`ctx.get('fs')`、启用前缓存的旧服务或其他不经过代理的访问路径不保证获得额外目录授权。该插件针对 DSH 0.2.0-rc.2。
- 对已启动进程，修改或删除目录不会撤销它已有的权限。目录检查不能消除本机进程并发更换路径造成的所有竞态。
- 保存的是配置而非逐项探测结果：不存在或不合要求的可写目录会被忽略，插件不会创建目录。

## 隐藏路径与密钥掩码

在同一设置页中，可逐行添加运行主机上的**绝对文件或目录路径**。文件和目录子树会被尽力保护，配置的隐藏路径优先于可写目录；还可开关常见敏感文件名防护和已知密钥格式掩码。隐藏路径不支持通配符或路径两端的空白字符；后者会被明确拒绝而不会静默改写。错误的隐藏路径配置会使工具调用被拒绝，直到用户在设置中修正；已有无效、空白或多行条目时，替换列表前必须明确确认，不会在修改其他设置时静默删除。若配置类型错误导致表单不可用或提示冲突，请通过 DSH 原始配置编辑器修正后重启；不要通过关闭沙箱来绕过。

### 查看和调整规则

设置页 **规则明细** 展示每个内置文件名、目录名、示例例外、通配符检查和结果掩码的规则 ID 与匹配模式，可搜索并逐项启停。工具调用被名称规则阻止时会给出规则 ID，不回显受保护路径；部分结果掩码也会在提示中给出规则 ID。规则可能重叠：停用一条规则不保证其他规则不会命中同一内容。旧版配置升级后默认仍启用原有规则；默认示例放行包含 `.env.example`、`.env.sample`、`.env.template` 和 `.env.dist`，若这些文件含真实机密，应将其加入隐藏路径。

- **额外文件名模式**：每行一个 basename，最多一个 `*`，如 `*.private`；**额外目录名**每行一个字面路径段。Shell 文本扫描是保守启发式，普通文字也可能命中自定义名称。存在自定义名称或目录规则时，`custom-glob` 默认保守拦截通配符文件选择器；可在规则明细中单独停用，但这会降低保护。
- **名称规则路径例外**：每行一个主机绝对路径；目录包含子目录，仅排除名称和目录规则，**不覆盖显式隐藏路径**。符号链接解析后的目标须仍在例外范围内；无法解析时不放行。例外路径不能包含 `.`、`..` 段；含通配符或 `..` 的工具输入不应用名称路径例外。例外会降低保护，请仅添加信任的文件或目录。
- **自定义掩码前缀**：每行 `前缀:最少后缀长度`，例如 `demo_:16`；前缀只能包含字母、数字、`_` 和 `-`，长度 3–64 且包含字母，后缀长度为 4–128，实际后缀字符为字母、数字、`_` 和 `-`。规则不接受任意正则，以限制正则拒绝服务风险。**配置以明文保存，不要输入真实密钥**。
- 保存安全规则或关闭保护时需明确确认；修改草稿或 revision 后确认失效。若降级或手工配置留下未知的已停用规则 ID，工具调用将保守拒绝，需在规则明细中显式移除该 ID 并保存。

插件不提供供 Agent 修改安全策略的专用工具；插件管理、配置文件和其他高权限渠道仍有各自的访问权限。

**这不是操作系统级保密边界。** 路径 guard 只能分析常见的工具参数及命令文本；Shell 变量、解释器、编码、硬链接、已打开的文件句柄，以及不经工具管线的访问可能绕过。默认敏感文件名规则不能保证拦截所有符号链接别名。结果掩码只识别部分已知格式；图片、附件、编码或拆分的密钥、异步通知及其他输出渠道可能泄漏。

工具结果在 post-execute 后仍可由工具自身的 `finalizeContent` 改写；某些工具的结构化输出、错误或附加上下文无法安全替换时，本插件可能阻止整条结果。单个字符串超过一百万字符、结构过深或无法确认搜索／命令结果的基准目录时，也会拒绝该结果。搜索或命令结果中匹配隐藏路径的整行可能被隐藏，包括同一行的其他条目。工具调用参数可能在结果脱敏之前进入会话记录；不要把明文密钥放在命令行或工具参数中。已有会话历史、其他日志、工具侧副作用及已发生的网络访问不会被清理或撤回。掩码过的文本可能不完整，**不要直接写回源文件**。关键密钥应放在 Agent 无权读取的环境中，而不是只依赖本插件。

## 开发与测试

```sh
pnpm install --ignore-scripts
DSH_APP_DIR=/path/to/dsh pnpm test
```

Windows PowerShell 可使用 `$env:DSH_APP_DIR = 'C:\path\to\dsh'; pnpm test`；路径应指向包含 DSH `node_modules` 的目录。已安装 DSH 文件系统集成测试在 Windows 上会运行，Linux 专用的 runner 参数测试会跳过。

当前测试包含 Windows 路径语义模拟、macOS Seatbelt 参数测试，以及已安装 DSH 文件沙箱的双工作区隔离、全局目录、写入编辑和撤销回归；Linux 还覆盖 bwrap / Landlock provider 参数。未设置 `DSH_APP_DIR` 时真实 DSH 集成测试会跳过，应检查测试输出；双工作区文件测试还要求 fixture 不位于 DSH 默认可写临时目录内。Windows NTFS 和 macOS 受限进程仍需对应主机实测。

另有默认跳过的 Windows 原生 ACL 验收，仅供**可丢弃 Windows 测试机、本地 NTFS 和独立测试账号**使用。它会在当前目录创建专用测试树，并真实修改其中目录的 ACL；路径组件的大小写必须与物理路径一致，无法确认时会拒绝清理并保留测试目录。正常完成时会尝试删除测试树，但异常退出或 ACL 拒绝可能导致残留；不应在真实工作区或敏感目录执行：

```powershell
$env:DSH_APP_DIR = 'C:\path\to\dsh' # 包含 DSH node_modules 的目录
$env:DSH_WINDOWS_ACL_E2E = '1'
$env:DSH_WINDOWS_BASH_PATH = 'C:\path\to\bash.exe' # 可选：DSH 实际使用的 Bash 可执行文件
node --test tests/windows-native.test.js
Remove-Item Env:DSH_WINDOWS_ACL_E2E
Remove-Item Env:DSH_WINDOWS_BASH_PATH -ErrorAction SilentlyContinue
```

该验收会用 DSH 0.2.0-rc.2 的真实 ACL runner 验证主目录和附加目录可写、其他目录和只读模式拒写，还检查 junction 工作区、同一会话的临时目录复用及不同会话的临时目录写入隔离。设置 `DSH_WINDOWS_BASH_PATH` 时，还会在该 runner 下实际启动指定 Bash，检查实验开关关闭、主目录、附加目录、无关目录和只读模式；未设置时 Bash 子测试单独标记为 SKIP。该子测试要求 Bash 支持 Git for Windows 的 `pwd -W`，先核实实际工作目录再写测试文件；无法核实时会失败而非写入其他目录。此项测试直接覆盖 ACL runner，不等同于 DSH Shell 工具全链路验收。它要求 Bash 已启动且目标写入错误明确报告权限拒绝，runner 未启动、工作目录不符或其他写入错误都不能算作成功拒写。**未启用或不在 Windows 时测试会被跳过且命令可能返回 0，必须检查输出中该测试确实通过而不是 SKIP。**sandbox 初始化后测试失败、超时、进程异常或清理报错时会保留测试目录，进程和 ACL 的清理无法保证；应检查或销毁测试机，不要扩大清理范围。尚未在 Windows 运行该测试，无法保证权限修改或清理行为。
