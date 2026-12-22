# DSH 额外可写目录

在 `workspace-write` 模式下为 DSH 增加用户指定的可写目录，并在设置中提供目录编辑界面。默认没有额外授权。本插件参考 [dsh-extra-paths](https://github.com/0x7a76/dsh-extra-paths) 的服务包装与目录授权逻辑，只保留额外目录功能；许可见 [LICENSE](./LICENSE)。

## 使用

在 DSH 设置中打开 **额外可写目录**，每行输入一个目录绝对路径，保存后应用于该配置档案的会话。例如 Linux 的 `/srv/shared` 或 Windows 的 `C:\shared`。仅已存在的物理目录生效；根目录、相对路径、符号链接路径及不存在的路径不会获得授权。目录及其子目录均可写，只应添加信任的路径。

- 只在 `workspace-write` 生效，`read-only` 不会因此获得写权限。
- **Linux**：文件工具 `write`、`edit` 和 bwrap / Landlock 受限 shell 支持额外目录。已在 Linux 的运行中 DSH 测试文件工具及 shell。
- **macOS**：文件工具与 Seatbelt 受限 shell 的授权逻辑已实现，但尚未在 macOS 上实测。
- **Windows**：文件工具 `write`、`edit` 的路径处理已实现，但尚未在 Windows 上实测。当前 DSH Windows ACL 受限 shell **不支持**通过此插件增加可写目录；PowerShell / bash 的沙箱权限不会随配置扩大。
- 通过 Cordis 内部 `internal/get` 包装服务，对 DSH 版本敏感；通过 `ctx.get('fs')` 取得的服务、启用前缓存的服务或其他不经过代理的访问路径不受影响。该插件目前针对 DSH 0.2.0。
- 对已启动进程，修改或删除目录不会撤销它已有的权限。目录检查不能消除本机进程并发更换路径造成的所有竞态。
- 保存的是配置而非逐项探测结果：不存在或不合要求的目录会被忽略，插件不会创建目录。

## 开发与测试

```sh
pnpm install --ignore-scripts
DSH_APP_DIR=/path/to/dsh pnpm test
```

Windows PowerShell 可使用 `$env:DSH_APP_DIR = 'C:\path\to\dsh'; pnpm test`；路径应指向包含 DSH `node_modules` 的目录。已安装 DSH 文件系统集成测试在 Windows 上会运行，Linux 专用的 runner 参数测试会跳过。

当前测试包含 Windows 路径语义模拟、macOS Seatbelt 参数测试，以及已安装的 Linux DSH 文件沙箱与 bwrap / Landlock provider 参数测试；Windows NTFS 和 macOS 受限进程仍需对应主机实测。
