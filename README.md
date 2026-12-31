# 深渊回响 ABYSSAL ECHO · DSH Agent 作战大屏插件

> `dsh-abyssal-echo` 1.0.0 — 一个可移植的 DeepSeek Harness（DSH）bundle 插件：把 DSH 里看不见的 Agent 运行，变成一片可环绕、可下潜、可复盘的深海声呐场。

[![CI](https://github.com/QIFANAI/dsh-abyssal-echo/actions/workflows/ci.yml/badge.svg)](https://github.com/QIFANAI/dsh-abyssal-echo/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-cyan.svg)](LICENSE) [![DSH](https://img.shields.io/badge/DSH-%5E0.4.0--rc.1-8A2BFF.svg)](INSTALL.md)

- **真实 WebGL2 渲染**：37,440 三角面虹彩鲸体、声呐穹顶 / 测深海床 / 潮池花冠三套程序化底座、HDR 双通道泛光、点云星尘 / 鱼群 / 尾迹 / 锚点火花；三视角（全景声呐 · 任务海图 · 鲸群编队），自由相机、对象锁定、详情卡、黑匣子、回波流、作战手册。
- **可选择是否接入会话实时数据**：
  - **实时接入（默认 `dataSource: live`）**：Host 半片只读订阅 DSH 0.4 会话事件（`session/created`、`session/event`、`session/disposed`），经 Telemetry Hub 折成回放大屏事件，120ms 合并 SSE 推送；主鲸 = 当前根会话主代理，五头小鲸 = 真实子代理（`subagent/*` 会话），任务海图 = `team/task`（无 Team 时回退到 `todo/write`），回波 = `tool/call → tool/result`，琥珀声障 = `approval/asked → decided`，减压上浮 = `compaction/*`，记忆珍珠 = `deliverables/presented`，深潜器 = `job/registered → settled`，重试 = `llm/retry*`。**没有对应事件就没有脉冲**。
  - **离线回放（`dataSource: replay`）**：完整保留 150 秒「声呐剧场」演示剧本（片头、时间轴拖拽、节拍跳转、4× 速度），不读取任何会话。
  - 两种模式可在 DSH 设置页、大屏右上角开关、或 `cordis.patch.yml` 配置里任意切换。
- **三种打开方式**：DSH 内全屏覆盖层（右下角悬浮入口按钮 + `Ctrl/⌘ + Shift + B`）；第二屏 / 投屏（5 分钟一次性票据链接 → 系统浏览器，只读遥测）；离线单文件（`assets/screen.html` 可直接双击打开，等同原 150 秒演示）。
- **隐私优先、只读**：不向任何 Session 写入事件；不读取、不转发、不落盘对话正文；工具参数只保留工具名 + ≤28 字摘要（路径只留 basename）；`privacy: ghost` 隐身模式把所有摘要替换为类型名；黑匣子只落盘已脱敏的元数据（8MB 轮转，可关）。
- **零运行时依赖、可移植**：仅用 Node 内置模块与浏览器标准 API；没有 npm 依赖、没有安装 / 构建脚本、没有原生二进制、没有外网请求。Windows / macOS / Linux 上的 DSH Desktop / Web 通用（本机在 Windows 11 + DSH 0.4.0-rc.2 上端到端验证；macOS 未在实机跑过，但代码路径全部跨平台）。

## 截图

<p>
  <img src="docs/screenshots/01-dsh-launcher.png" alt="DSH 右下角悬浮入口" width="430" />
  <img src="docs/screenshots/02-settings-live-switch.png" alt="设置页 · 实时接入开关" width="430" />
</p>
<p>
  <img src="docs/screenshots/03-overlay-live-real-tool-call.png" alt="覆盖层 · 实时模式下的真实工具调用" width="430" />
  <img src="docs/screenshots/04-overlay-replay.png" alt="覆盖层 · 离线回放模式" width="430" />
</p>
<p>
  <img src="docs/screenshots/05-live-sonar-all-phases.png" alt="实时声呐场" width="430" />
  <img src="docs/screenshots/06-live-task-chart.png" alt="实时任务海图" width="430" />
</p>
<p>
  <img src="docs/screenshots/07-live-pod-formation.png" alt="鲸群编队" width="430" />
  <img src="docs/screenshots/08-second-screen.png" alt="第二屏大屏模式" width="430" />
</p>

## 安装（把安装包丢进 DSH 会话即可）

> **从 GitHub 安装**：到 [Releases](https://github.com/QIFANAI/dsh-abyssal-echo/releases) 下载资产 `dsh-abyssal-echo-1.0.0.tgz`，把它拖进 DSH 会话即可；无需联网、无需装依赖、无需 git。

把 `dsh-abyssal-echo-1.0.0.tgz` 拖进 DSH 会话，对 DSH 说：

> 安装这个本地插件包。

包内顶层有 `INSTALL_FOR_DSH.md`，DSH 的 Agent 会按其中步骤调用 `plugin_manager` 的 `install_bundle` 完成装配。不需要联网，不需要安装依赖。装完按提示正常重启一次 DSH（若返回 `restart-required`）。

手动 / 其他方式见 [INSTALL.md](INSTALL.md)。

## 装好之后

| 入口 | 说明 |
| --- | --- |
| 悬浮按钮 | DSH 窗口右下角「深渊回响」胶囊按钮（`launcher` 可关） |
| 快捷键 | `Ctrl + Shift + B`（macOS `⌘ + Shift + B`）开 / 关全屏覆盖层；`Esc` 退出（优先收起手册 / 解除锁定） |
| 设置页 | `设置（Ctrl+,）→ 深渊回响 · 作战大屏`：实时接入 / 离线回放、跟随会话、隐私模式、入口按钮、快捷键、音效、动效、黑匣子、生成第二屏链接、恢复默认 |
| 大屏内 | 右上角 `LIVE / REPLAY` 状态 + 「会话 · 自动跟随 ▾」「切到回放 / 接入实时」「✕ 退出」；`1 2 3` 切视角、`I` 作战手册、`M` 音效、`H` 沉浸、`F` 全屏；拖拽环绕 / 滚轮缩放 / 点击锁定 |
| 第二屏 | 设置页「生成第二屏链接」→ 系统浏览器打开（一次性票据 5 分钟有效，只读屏幕令牌 12 小时） |

## 设置项

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 插件总开关 |
| `dataSource` | `live` | `live` 接入实时会话事件；`replay` 离线 150 秒回放演示 |
| `follow` | `auto` | 实时模式跟随哪个会话：`auto` 自动跟随最近活跃的根会话，或具体 `session-…` id |
| `privacy` | `standard` | `standard` 工具名 + ≤28 字摘要；`ghost` 隐身模式，摘要全部替换为类型名 |
| `sound` | `false` | 大屏环境音效默认开关（浏览器仍需一次点击 / 按键起音） |
| `motion` | `full` | `full` 完整动效；`reduce` 减少动态（停用 CSS 动画 / 过渡） |
| `launcher` | `true` | 右下角悬浮入口按钮 |
| `hotkey` | `true` | `Ctrl/⌘ + Shift + B` |
| `blackbox` | `true` | 黑匣子元数据落盘 `~/.dsh/abyssal-echo/blackbox/*.jsonl`（8MB 轮转） |

配置层：`cordis.patch.yml`（默认值）← `~/.dsh/abyssal-echo.json`（设置页保存的覆盖值，原子写入，只接受已知字段）。

## 真实事件 → 画面映射（DSH 0.4）

| DSH 会话事件 | 画面 |
| --- | --- |
| `session/title` · `request/context` · `model/selection` | 顶部任务名、模型芯片、上下文窗口 |
| `turn/start` · `step/start` · `turn/end` | 回合 / 步骤计数、回合充能、结束收束；`turn/end` 收束该单元悬挂调用 |
| `tool/call` | 声呐脉冲（按工具族分扇区）+ 回波流条 + 黑匣子；标签 = 工具名 + ≤28 字摘要 |
| `tool/result` | 回波归心（成功薄荷 / 失败珊瑚 + 镜头微震），耗时 = 真实耗时 |
| `assistant/message` (`usage`) | TOKENS 输入 / 缓存 / 输出、缓存命中、≈ 费用；上下文压力 = `inputTokens ÷ contextWindow` |
| `approval/asked` · `approval/decided` | 琥珀声障环围鲸 + 阶段胶囊「等待授权」→ 通过 / 拒绝 |
| `session/created` (origin=subagent) · `subagent/catalog` | 新鲸入列（五色队友位按 LRU 复用）；编队卡显示真实子代理标签 |
| `team/task` (v2) | 任务海图节点 / 依赖弧 / 归属色 / 修订号；无 Team 时回退 `todo/write` |
| `agent/inbox/spliced` (agent-message) · `team/message/queued` | 鲸歌弧线（发送方 → 接收方），摘要 ≤22 字 |
| `user/message` | 鲸歌：`用户指令 · N 字`（绝不显示正文） |
| `compaction/start` → `compaction/summary` → `compaction/end` | 减压上浮（鲸体上浮、气泡升环、压力表按 `shadowedTokenCount / contextWindow` 估算回落，并标注 ≈） |
| `deliverables/presented` | 记忆珍珠 / 产出浮标（最多 4 枚，取 basename 与描述摘要） |
| `job/registered` · `job/settled` | 后台深潜器 RUNNING → SETTLED（保留最近 8 条） |
| `llm/retry` · `llm/retry-started` | 阶段提示与黑匣子记录（错误码 + 退避毫秒） |

> 未列入的事件类型（如 `request/header`、`assistant/message.stream`、`session-log-deepseek/*`）不读取、不缓存、不转发；事件表未来新增的类型按「未知即忽略」降级。

## 架构

```text
DSH Host (Node · 随 DSH 进程启动)
 ├─ ctx.on('session/created' | 'session/event' | 'session/disposed')   ← 只读、含子代理会话
 ▼
Telemetry Hub (lib/telemetry.mjs)   4,096 全局环 · 每会话 4,000 事件环 · seq 幂等 · 摘要 ≤28 字 · 不存正文
 ├─ GET  /abyssal-echo/api/state           首帧 / 重连快照（会话列表 + 选中会话 echoEvents + nowT + seq）
 ├─ GET  /abyssal-echo/api/stream          SSE：120ms 合并 · 15s 心跳 · sinceSeq 续传 · gap 重同步 · focus/settings 控制帧
 ├─ POST /abyssal-echo/api/settings        校验并原子保存 ~/.dsh/abyssal-echo.json
 ├─ POST /abyssal-echo/api/ticket          第二屏一次性票据（5 分钟）→ 只读屏幕令牌（12 小时，x-ae-token）
 ├─ GET  /abyssal-echo/screen              单文件屏幕文档 + 每请求 boot 注入（同源 cookie 或票据 / 令牌）
 └─ GET  /abyssal-echo/api/screen/state|stream   令牌校验后的只读遥测（第二屏用）
        ▼ 同源 fetch stream（EventSource 不能带 header，所以 fetch + ReadableStream 自解析 SSE）
Client 渲染层 (assets/screen.html · 单文件 361KB · 零依赖)
 ├─ DSH 内全屏覆盖层（/abyssal-echo/screen?embed=1，同源 iframe；关闭即卸载、停 rAF 与 SSE）
 ├─ 第二屏 /abyssal-echo/screen?ticket=…（系统浏览器，只读）
 └─ 离线：直接双击 assets/screen.html（回放演示）
```

客户端半片 `lib/client.js` 通过 `window.__ModuleLoader__.load` 注册 `shell.overlay`（入口按钮 + 覆盖层 iframe）与 `settings.section`（设置页）；不依赖宿主内部模块，仅 `require('react')`。

## 包内容

```text
package/
├─ package.json / cordis.patch.yml / icon.svg / locale/{zh,en}.json
├─ index.js                      Host 入口：路由 / SSE / 票据 / 屏幕文档
├─ lib/telemetry.mjs             Telemetry Hub（事件映射 + 环 + SSE + 黑匣子）
├─ lib/settings.mjs              默认值 / 校验 / 原子持久化
├─ lib/screen.mjs                屏幕文档缓存与 boot 注入
├─ lib/client.js                 Web Client：入口按钮 / 覆盖层 / 设置页
├─ assets/screen.html            单文件大屏（含实时适配层 live.js；由 scripts/build.mjs 从 src/ 构建）
├─ src/screen/                   屏幕源码（v4 demo 源 + live.js + live.css）
├─ scripts/build.mjs             重新构建 assets/screen.html（开发用，Node ≥ 20）
├─ scripts/host-smoke.mjs        92 项离线 Host 冒烟（零依赖）
├─ INSTALL_FOR_DSH.md / INSTALL.md / README.md / CHANGELOG.md / LICENSE
└─ docs/DETAIL*.md               插件详情页文档
```

## 离线自检与重建

```sh
node scripts/host-smoke.mjs     # 92 passed, 0 failed · HOST SMOKE OK（纯 Node 内置模块）
node scripts/build.mjs          # 由 src/screen/* 重建 assets/screen.html
```

## 端到端验证（本机实测，2026-12-31）

- **真实 DSH 宿主**（Windows 11 + DSH 0.4.0-rc.2，测试 web profile 通过 `dsh plugin --profile <测试> add dsh-abyssal-echo-1.0.0.tgz` 装包，等价于 `plugin_manager install_bundle`；`dsh --profile <测试> --no-open --port 3191` 启动）：
  - 页面出现右下角「深渊回响 LIVE · 作战大屏」悬浮按钮；`/abyssal-echo/api/health` 返回 `ok:true`、`screenBuilt:true`。
  - 点击入口打开覆盖层：同源 iframe 载入 `/abyssal-echo/screen?embed=1`，boot.mode = live，SSE 已连接，大屏右上角显示 `LIVE 实时接入 / 会话 · 自动跟随 ▾ / 切到回放 / ✕ 退出`，0 控制台错误。
  - 用真实会话对话驱动：发「只回复 OK」→ Hub 收到 `session/title`、`request/context`、`turn/start`、`step/start`、`user/message`、`assistant/message.usage`（seq 7）；再发「请调用 pwsh 工具执行 Get-Date」→ 真实 `tool/call`、`job/registered → settled`、`tool/result`（4.0s）、`usage`、`pressure`、`turn/end`（seq 15）。大屏黑匣子逐条显示真实事件，回波流 `1 CALLS · 0 ERR · 1 MSG`，后台任务显示 `pwsh · Get-Date · SETTLED`，任务名/模型芯片/tokens 均为真实值。
  - 在覆盖层里点「切到回放」→ 设置写入 `dataSource: replay` 并重载为原 150 秒演示（`seek(51.2)` 进入等待授权阶段、33 calls）；再点「接入实时」→ 回到实时并重连。
  - 设置页 `设置 → 深渊回响 · 作战大屏` 正常渲染并即时保存（点「隐身」写入 `privacy: ghost`，恢复后为 `standard`）。
  - 第二屏：`POST /abyssal-echo/api/ticket` 生成一次性链接 → 全新无 Cookie 浏览器上下文打开后 `AeLive.status() = live / connected`、`token` 存在、`embed:false`、无控制台错误；同一票据二次打开返回 403；无 Cookie 直接 `POST /abyssal-echo/api/settings` 返回 401。
- **离线 Host 冒烟**：`92 passed, 0 failed · HOST SMOKE OK`（在解压后的 `package/` 中复跑同样通过）。
- **无头 Chrome 渲染检查**：离线回放（`screen.html?nointro=1`，`seek(51.2)` → approval / 33 calls / 0 错误）；实时模式对接真实 Telemetry Hub 事件脚本（快照 + SSE 120ms 合并 + 授权 / 压缩 / 交付 / 推理 / 调用工具全阶段 + 声呐 / 海图 / 编队三视角截图），0 控制台错误。
- 验证用测试 profile、测试设置文件、黑匣子目录与测试会话均已清理，未改动用户的 desktop profile。
- WebGL2 需要 Chrome / Edge / Electron 且开启硬件加速；不可用时显示降级提示（数据面板仍工作）。

## 已知限制

- 实时模式把任意子代理映射到五头固定主题队友鲸上（按 LRU 复用槽位），同一时刻超过 5 个子代理时最早的会被替换；任务海图固定 8 个节点，超过时回收最久未更新的节点。
- 任务海图在会话没有 Team 任务时回退到 `todo/write`（个人待办）；两者都出现后只显示 Team 任务。
- 上下文压力按最近一次 `assistant/message.usage.inputTokens ÷ request/context.contextWindow` 计算；压缩后的回落值由 `shadowedTokenCount` 估算，下一次模型用量到达后校正，界面标注 ≈。
- 估算费用使用内置价目（输入 ¥2 / 缓存 ¥0.5 / 输出 ¥8 每百万 token），仅作展示并带「≈」。
- 实时接入只累积插件运行期间收到的实时事件（不重放安装前的历史会话；已存在的活跃会话在 Host 启动后会重新收到后续事件，标题等元数据随新事件到来更新）；快照只保留每个会话最近 4,000 条 echo 事件。
- 第二屏令牌保存在 Host 进程内存中，重启 DSH 后需重新生成链接。
- macOS 未在实机上运行过；实现只使用跨平台 Node 内置模块与标准浏览器 API。

## 许可

MIT（见 LICENSE）。图形、着色器、剧本与代码均为本工程自研；不含任何第三方参考作品的代码或素材。
