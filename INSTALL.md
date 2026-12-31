# 安装与使用 · dsh-abyssal-echo 1.0.0（深渊回响 · Agent 作战大屏）

一个可移植的 DeepSeek Harness（DSH）bundle 插件：真实 WebGL2 深海声呐剧场 + 可选的 DSH 会话实时数据接入 + 离线 150 秒回放演示。

- **运行时无 npm 依赖、无构建脚本、无原生二进制、无外网请求**；屏幕文档、图标、语言文件随包提供。
- 支持 Windows 与 macOS（以及 Linux）上的 DSH Desktop / Web；DSH 版本要求 `^0.4.0-rc.1`（在 `0.4.0-rc.2` 上实机验证）。

## 1. 最省事：把安装包交给 DSH，让它自己装配

把 **`dsh-abyssal-echo-1.0.0.tgz`** 拖进 DSH 会话，对 DSH 说：

> 安装这个本地插件包。

包内顶层有 `INSTALL_FOR_DSH.md`，DSH 的 Agent 会按其中步骤用 `plugin_manager` 的 `install_bundle` 完成安装；**不需要联网、不需要安装 Node 依赖**。若返回 `restart-required`，正常重启一次 DSH 即可。

如果你先解压了包（`tar -xzf dsh-abyssal-echo-1.0.0.tgz` 得到 `package/`），也可以把 `package/` 目录交给 DSH 安装（DSH 插件管理器同样支持本地目录）。

## 2. 手动安装（Windows / macOS 相同）

1. 解压 `.tgz`：`tar -xzf dsh-abyssal-echo-1.0.0.tgz` → 得到包含 `package.json`、`index.js`、`lib/`、`assets/` 的 `package/` 目录。
2. 打开 DSH → **插件** → **添加插件**，选择这个 `package/` 目录（或按当前 DSH 版本界面提供的本地目录安装入口）。
3. 或者在终端用 DSH 自带 CLI：`dsh plugin --profile <profile> add <解压后的 package 目录或 .tgz>`，然后启动 / 重启 DSH。
4. 安装后 bundle 会插入并启用 `abyssal-echo` 一行；不要手工编辑 profile 的 `package.json` / `cordis.patch.yml`。

**卸载**：DSH 插件页移除 `dsh-abyssal-echo`（或 `plugin_manager` 的 `remove_bundle`）后正常重启；插件不写系统级文件。

## 3. 安装后会发生什么

- **入口**：DSH 窗口右下角出现「深渊回响」悬浮按钮；`Ctrl + Shift + B`（macOS `⌘ + Shift + B`）可随时开关全屏覆盖层。可在 `设置（Ctrl+,）→ 深渊回响 · 作战大屏` 关闭入口按钮 / 快捷键。
- **数据源开关（核心）**：默认 **实时接入** —— 只读订阅 DSH 会话事件（当前最活跃的根会话 + 它的子代理）。没有实时事件时画面保持待命。也可以在设置页或大屏右上角切到 **离线回放**，播放完整 150 秒演示剧本。
- **大屏内操作**：拖拽环绕 / 滚轮缩放 / 右键或 Shift 拖拽平移 / 点击鲸体·珍珠·标签·海图节点锁定并弹出详情卡 / 双击复位；`1 2 3` 或 `V` 切视角；`Space` 暂停（回放）；`I` 作战手册；`M` 环境音效；`H` 沉浸模式；`F` 全屏；`Esc` 逐级退出（手册 → 锁定 → 退出大屏）。大屏右上角有 `LIVE/REPLAY` 状态、「会话 · 自动跟随 ▾」「切到回放 / 接入实时」「✕ 退出」。
- **第二屏**：设置页 →「生成第二屏链接」→ 5 分钟内有效的一次性票据链接，在系统浏览器 / 电视 / 投屏打开；只读遥测，屏幕令牌 12 小时有效，重启 DSH 后失效。

## 4. 设置与回退

设置页位于 `设置（Ctrl+,）→ 深渊回响 · 作战大屏`，自动保存、即时生效（数据源 / 跟随会话切换会让大屏重新载入快照）。保存位置：`~/.dsh/abyssal-echo.json`（Windows `%USERPROFILE%\.dsh\abyssal-echo.json`）。

| 字段 | 默认 | 作用 |
| --- | --- | --- |
| `dataSource` | `live` | 是否接入会话实时数据：`live` / `replay` |
| `follow` | `auto` | 实时模式跟随 `auto`（最近活跃根会话）或某个 `session-…` |
| `privacy` | `standard` | `standard` 摘要 / `ghost` 隐身（全部替换为类型名） |
| `sound` | `false` | 环境音效默认开关 |
| `motion` | `full` | `full` / `reduce` |
| `launcher` / `hotkey` | `true` | 悬浮入口按钮 / 全局快捷键 |
| `blackbox` | `true` | 黑匣子元数据落盘（8MB 轮转，仅脱敏元数据） |

也可以在 `cordis.patch.yml` 的 `abyssal-echo` 行里改默认值（优先级：patch 默认值 < 设置页保存值）。

## 5. 常见问题

| 现象 | 排查 |
| --- | --- |
| 安装包无法被接受 | 确认 DSH ≥ 0.4.0-rc.1 且 target 是 `.tgz` 的绝对路径；若工具只接受目录，按 `INSTALL_FOR_DSH.md` 解压到持久目录后把 `package/` 目录作为 target。不要传 `approvedBuilds`。 |
| 装完界面没有变化 | 正常重启一次 DSH（不要杀进程）。仍无入口按钮时，看 `设置 → 深渊回响` 是否存在；在「插件」页确认 `dsh-abyssal-echo` 已启用且无加载错误。 |
| 实时模式一直「等待会话 / 待命」 | 说明当前没有活跃的根会话事件。先在 DSH 里打开 / 发起一个会话并发送消息；或在设置里把「跟随哪个会话」改为「自动跟随」，或切到「离线回放」确认渲染器正常。 |
| 大屏不显示当前会话 | 检查设置页「跟随哪个会话」是否锁定了别的会话；选择「自动跟随最近活跃会话」。 |
| 第二屏打不开 / 票据无效 | 票据 5 分钟一次性有效；在 DSH 大屏设置里重新生成。第二屏只能通过链接里的票据换取只读令牌，不能直接改设置。 |
| 大屏里没有退出按钮 | 大屏右上角的「✕ 退出」在覆盖层内可用；也可按 `Esc`（先关手册 / 解除锁定，再退出）或直接按 `Ctrl/⌘ + Shift + B`。 |
| macOS 能用吗 | 插件只用跨平台 Node 内置模块与标准浏览器 API，设计上 Windows / macOS / Linux 通用；本包在 Windows 11 + DSH 0.4.0-rc.2 实机验证，macOS 未实机跑过。若遇问题请附 DSH 版本与日志。 |

## 6. 离线自检与可复现构建

在解压的 `package/` 目录（Node ≥ 20；不需要 npm 安装或网络）：

```sh
node scripts/host-smoke.mjs     # 92 项：设置 / 事件映射 / 隐私 / SSE / 票据 / 屏幕文档 / 黑匣子
node scripts/build.mjs          # 从 src/screen/* 重建 assets/screen.html（仅改屏幕源码后需要）
```

## 7. 隐私与数据边界

- 只读：仅监听 `session/created`、`session/event`、`session/disposed`；不向 Session 写入、不写自定义事件、不修改对话与配置。
- 不读取 / 不转发 / 不落盘对话正文：`assistant/message` 只取 `usage` 数字；`user/message` 只显示字数；`tool/call` 只保留工具名 + ≤28 字参数摘要（路径取 basename）；消息摘要 ≤22 字；隐身模式下全部替换为类型名。
- 黑匣子：`~/.dsh/abyssal-echo/blackbox/<session>.jsonl`，只含已脱敏的 echo 事件（与 SSE 同构），单文件 8MB 自动轮转；可在设置里关闭。
