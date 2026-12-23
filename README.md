# DSH 额外可写目录

在 `workspace-write` 模式下为 DSH 增加用户指定的可写目录，并可配置隐藏路径和工具结果中的密钥掩码。默认没有额外可写目录；常见敏感文件名防护与密钥掩码默认开启。插件参考 [dsh-extra-paths](https://github.com/0x7a76/dsh-extra-paths)、[dsh-hidden-paths](https://github.com/Gabrip780/dsh-hidden-paths) 和 [secret-guard](https://github.com/JohnXu22786/secret-guard)，相关许可见 [LICENSE](./LICENSE)、[隐藏路径规则许可](./vendor/HIDDEN-PATHS-LICENSE) 与 [密钥掩码参考许可](./vendor/SECRET-GUARD-LICENSE)。

## 使用

在 DSH 设置中打开 **文件访问与密钥保护**：全局可写目录应用于该配置档案的所有工作区；在“工作区附加目录”中添加工作区主目录的绝对路径，并逐行填写只属于该工作区的附加目录。全局和对应工作区的目录合并生效，同一主路径的会话共享配置，父子工作区不会继承；移动工作区后须更新配置。无会话调用使用 DSH 配置的默认工作区。旧版全局配置保留。仅已存在的物理附加目录生效；根目录、相对路径、符号链接路径及不存在的路径不会获得授权。目录及其子目录均可写，只应添加信任的路径。

工作区关联借鉴 [multi-root-workspace](https://github.com/cherrchen/dsh-plugin-multi-root-workspace) 的主根模型，但本插件没有实现其 Registry、Files 浏览、单目录访问级别和 Windows shell runner；与该插件同时启用的兼容性未经验证。

- 只在 `workspace-write` 生效，`read-only` 不会因此获得写权限。
- **Linux**：文件工具 `write`、`edit` 和 bwrap / Landlock 受限 shell 支持额外目录。已在 Linux 的运行中 DSH 测试文件工具及 shell。
- **macOS**：文件工具与 Seatbelt 受限 shell 的授权逻辑已实现，但尚未在 macOS 上实测。
- **Windows**：文件工具 `write`、`edit` 的路径处理已实现，但尚未在 Windows 上实测。当前 DSH Windows ACL 受限 shell **不支持**通过此插件增加可写目录；PowerShell / bash 的沙箱权限不会随配置扩大。
- 通过 Cordis 内部 `internal/get` 包装服务，对 DSH 版本敏感；通过 `ctx.get('fs')` 取得的服务、启用前缓存的服务或其他不经过代理的访问路径不受影响。该插件目前针对 DSH 0.2.0。
- 对已启动进程，修改或删除目录不会撤销它已有的权限。目录检查不能消除本机进程并发更换路径造成的所有竞态。
- 保存的是配置而非逐项探测结果：不存在或不合要求的可写目录会被忽略，插件不会创建目录。

## 隐藏路径与密钥掩码

在同一设置页中，可逐行添加运行主机上的**绝对文件或目录路径**。文件和目录子树会被尽力保护，配置的隐藏路径优先于可写目录；还可开关常见敏感文件名防护和已知密钥格式掩码。隐藏路径不支持通配符或路径两端的空白字符；后者会被明确拒绝而不会静默改写。错误的隐藏路径配置会使工具调用被拒绝，直到用户在设置中修正。默认文件名规则把 `.env.example`、`.env.sample`、`.env.template` 和 `.env.dist` 当作示例放行；若这些文件含真实机密，应将其加入隐藏路径。插件不提供供 Agent 修改安全策略的专用工具；插件管理、配置文件和其他高权限渠道仍有各自的访问权限。

**这不是操作系统级保密边界。** 路径 guard 只能分析常见的工具参数及命令文本；Shell 变量、解释器、编码、硬链接、已打开的文件句柄，以及不经工具管线的访问可能绕过。默认敏感文件名规则不能保证拦截所有符号链接别名。结果掩码只识别部分已知格式；图片、附件、编码或拆分的密钥、异步通知及其他输出渠道可能泄漏。

工具结果在 post-execute 后仍可由工具自身的 `finalizeContent` 改写；某些工具的结构化输出、错误或附加上下文无法安全替换时，本插件可能阻止整条结果。单个字符串超过一百万字符、结构过深或无法确认搜索／命令结果的基准目录时，也会拒绝该结果。搜索或命令结果中匹配隐藏路径的整行可能被隐藏，包括同一行的其他条目。工具调用参数可能在结果脱敏之前进入会话记录；不要把明文密钥放在命令行或工具参数中。已有会话历史、其他日志、工具侧副作用及已发生的网络访问不会被清理或撤回。掩码过的文本可能不完整，**不要直接写回源文件**。关键密钥应放在 Agent 无权读取的环境中，而不是只依赖本插件。

## 开发与测试

```sh
pnpm install --ignore-scripts
DSH_APP_DIR=/path/to/dsh pnpm test
```

Windows PowerShell 可使用 `$env:DSH_APP_DIR = 'C:\path\to\dsh'; pnpm test`；路径应指向包含 DSH `node_modules` 的目录。已安装 DSH 文件系统集成测试在 Windows 上会运行，Linux 专用的 runner 参数测试会跳过。

当前测试包含 Windows 路径语义模拟、macOS Seatbelt 参数测试，以及已安装的 Linux DSH 文件沙箱与 bwrap / Landlock provider 参数测试；Windows NTFS 和 macOS 受限进程仍需对应主机实测。
