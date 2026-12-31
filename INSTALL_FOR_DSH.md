# 给 DSH 的安装说明 / Self-install instructions for DSH

这个文件是给 **DeepSeek Harness（DSH）里的 Agent** 看的。当用户把安装包（`.tgz`）拖进会话并说「安装这个插件」「装配它」时，请按下面步骤完成装配；**不要手工编辑 profile 的 `package.json` / `cordis.patch.yml`**，优先使用 `plugin_manager` 工具。

> 本包是 **DSH bundle 插件**（`dsh-abyssal-echo` 1.0.0，深渊回响 · Agent 作战大屏）。一个包同时含 Host 半片（只读订阅 DSH 会话事件 + Telemetry Hub + SSE + 路由 + 屏幕文档）与 Web Client 半片（悬浮入口按钮 + 全屏覆盖层 + 设置页）。所有素材已随包提供：**没有 npm 运行时依赖、没有 install/postinstall 构建脚本、没有原生二进制、没有外网下载**。适用 Windows、macOS 与 Linux 上的 DSH Desktop / Web；需要 DSH `^0.4.0-rc.1`（在 `0.4.0-rc.2` 上端到端验证）。

## 1. 定位安装包

用户拖入会话的文件是一个 npm 风格的 `.tgz`，标准名字是 **`dsh-abyssal-echo-1.0.0.tgz`**（用户或客户端可能把它重命名成中文名或放进附件目录；以用户给出的附件路径为准）。

- 压缩包内顶层目录是 `package/`，其中 `package.json` 的 `name` 是 `dsh-abyssal-echo`、`version` 是 `1.0.0`。
- 如果只有目录没有 tgz（用户已解压），直接使用包含 `package.json` 的那一层目录。

## 2. 首选：用 `plugin_manager` 一步安装

当环境里有 `plugin_manager` 工具（Standard / PTC / Creator 预设通常有；安装操作需要 `danger-full-access` 或本次调用的用户批准）时，直接把 **`.tgz` 的绝对路径**作为 target 调用：

```json
{ "action": "install_bundle", "target": "<安装包的绝对路径>/dsh-abyssal-echo-1.0.0.tgz" }
```

- `install_bundle` 接受本地目录、tarball（`.tgz`）、Git 地址与 npm 包名；本地 `.tgz` 会被识别为 tarball 并复制进当前 profile 的 `node_modules`。
- 本包**没有依赖和构建脚本**：不要传 `approvedBuilds`，也不要传 `registry`。
- 不需要联网；不要为了这个包运行任何额外的下载命令。

### 如果只接受本地目录而拒绝 `.tgz`（`invalid-spec` / `not-a-package`）

用系统自带 `tar`（Windows 10+ 与 macOS 均自带）解压到一个持久目录，再把其中的 `package/` **目录** 作为 target 调用 `install_bundle`：

```sh
mkdir -p "<持久目录>/dsh-abyssal-echo-1.0.0"
tar -xzf "<安装包绝对路径>/dsh-abyssal-echo-1.0.0.tgz" -C "<持久目录>/dsh-abyssal-echo-1.0.0"
# 得到 <持久目录>/dsh-abyssal-echo-1.0.0/package
```

```json
{ "action": "install_bundle", "target": "<持久目录>/dsh-abyssal-echo-1.0.0/package" }
```

不要选临时目录（重启会被清理），也不要在安装成功后立刻删除该解压目录（以目录方式安装时 profile 引用它）。

## 3. 确认结果

读取 `plugin_manager` 的返回：

| 返回 | 处理 |
| --- | --- |
| `application: "applied"` | 已生效。告诉用户如何打开大屏（见第 5 节）。 |
| `application: "restart-required"` | 安装已完成，请用户在方便时**正常重启 DSH**（不要杀进程、不要反复重装）。 |
| `already-installed` | 本机已装过。同版本无需重装（可 `set_plugin` 令其 enabled:true 重载）；确实要换版本时先 `remove_bundle` 再 `install_bundle`。 |
| `incompatible-version` | 把 `runtimeVersion` 与 `requirements` 告诉用户：本插件需要 DSH `^0.4.0-rc.1`（已验证 0.4.0-rc.2），请升级 DSH 后重试；不要申请版本豁免。 |
| `pendingBuilds` 非空 | 不应发生（本包无任何构建脚本）；若出现，告知用户而不要代为批准。 |

安装后 profile 的 `dsh.profile.bundles` 会追加 `dsh-abyssal-echo`，对应 bundle patch 插入并启用 `id: abyssal-echo` 这一行。

## 4. 安装后验收（推荐）

在解压后的 `package/` 目录（或直接在本包目录）运行纯 Node 内置模块的 Host 冒烟——不需要网络、不需要 Chrome、不需要任何依赖：

```sh
node scripts/host-smoke.mjs
```

应看到 **`92 passed, 0 failed`** 与 **`HOST SMOKE OK`**。它覆盖：设置校验与持久化、真实 DSH 0.4 事件载荷到回放大屏事件的映射（tool/approval/team/task/compaction/deliverables/job/retry…）、隐私脱敏（不泄露正文）、SSE 120ms 合并与 sinceSeq 续传 / gap、第二屏一次性票据与只读屏幕令牌、boot 注入与黑匣子。

真实效果需要 DSH 界面进程：安装（或重启）后，客户端半片把入口按钮与设置页挂进 DSH。

## 5. 装好后怎么用（告诉用户）

1. **入口**：DSH 窗口右下角出现「深渊回响」悬浮按钮（可在设置里隐藏）；或按 `Ctrl + Shift + B`（macOS 为 `⌘ + Shift + B`）打开全屏大屏覆盖层；`Esc` 或右上角「✕ 退出」关闭。
2. **是否接入实时数据**：打开 `设置（Ctrl+,）→ 深渊回响 · 作战大屏`，或大屏右上角的「切到回放 / 接入实时」按钮：
   - **实时接入（默认）**：只读订阅 DSH 当前最活跃的根会话（以及它的子代理）的真实事件；没有事件时画面保持待命，不造假的脉冲。可用「跟随哪个会话」锁定某个具体会话。
   - **离线回放**：播放内置 150 秒完整演示剧本，不读取任何会话。
3. **第二屏**：设置页「生成第二屏链接」会给出一张 5 分钟有效的一次性票据链接，可复制到系统浏览器 / 电视 / 投屏打开（只读遥测，12 小时屏幕令牌）。
4. **隐私**：插件只读 `session/created`、`session/event`、`session/disposed`；不写会话、不写自定义会话事件、不读取/转发/落盘对话正文；工具参数只保留工具名 + ≤28 字摘要；「隐身」模式把所有摘要替换为类型名。

## 6. 不会动到什么

- 不修改已有对话、工作区、模型 / 账户配置，不向任何 Session 写入事件。
- 设置只在用户保存时写入 `~/.dsh/abyssal-echo.json`（Windows 为 `%USERPROFILE%\.dsh\abyssal-echo.json`）。
- 黑匣子在开启时只把**已脱敏的事件元数据**写入 `~/.dsh/abyssal-echo/blackbox/<session>.jsonl`（单文件 8MB 自动轮转）；可在设置里关闭。
- 只有用户打开大屏（或第二屏）时才建立同源 SSE；关闭覆盖层即卸载 iframe、停止 rAF 与 SSE。

## 7. 没有 `plugin_manager` 工具时

让用户在 DSH 的 **插件 → 添加插件** 中选择解压后的 `package/` 目录（或把 `.tgz` 解压后选择该目录）；不要凭猜测手写 profile 文件。若用户坚持手动：等价命令是 `dsh plugin --profile <name> add <解压后的 package 目录或 .tgz>`，随后在 DSH 插件页启用 `dsh-abyssal-echo`。
