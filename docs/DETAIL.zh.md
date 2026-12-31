# 深渊回响 ABYSSAL ECHO · Agent 作战大屏

把 DSH 里看不见的 Agent 运行，变成一片**可环绕、可下潜、可复盘**的深海声呐场。主鲸是主代理，五头小鲸是子代理；工具调用化作声呐脉冲，结果化作回波，授权化作琥珀声障，上下文压缩是「减压上浮」，交付物凝成环绕主鲸的记忆珍珠。

## 核心能力

- **是否接入实时会话数据，由你决定**：设置页 / 大屏右上角一键切换「实时接入」与「离线回放」。
  - **实时接入（默认）**：只读订阅 DSH 0.4 会话事件（含子代理会话），真实事件驱动全部画面；没有事件就保持待命，绝不造假的脉冲。
  - **离线回放**：内置 150 秒完整演示剧本（片头、时间轴拖拽、关键节拍、4× 速度、音效），不读取任何会话。
- **三种入口**：DSH 右下角悬浮按钮、`Ctrl/⌘ + Shift + B` 全屏覆盖层、设置页「打开作战大屏」。
- **第二屏**：设置页生成 5 分钟一次性票据链接，在系统浏览器 / 电视 / 投屏打开只读遥测大屏。
- **三视角**：全景声呐（声压池 + 虹彩鲸体）、任务海图（测深海床 + 节点 / 依赖弧）、鲸群编队（潮池花冠 + 六鲸）。
- **真实 WebGL2**：37,440 三角面鲸体、HDR 双通道泛光、点云星尘 / 鱼群 / 尾迹 / 锚点火花、自由相机、对象锁定与详情卡、回波流、黑匣子、作战手册。

## 真实事件映射（DSH 0.4）

`session/title` · `request/context` → 任务名 / 模型 / 上下文窗口；`turn/*` · `step/start` → 回合与步骤；`tool/call` → 声呐脉冲；`tool/result` → 回波（成功 / 失败）；`assistant/message.usage` → tokens 与上下文压力；`approval/asked · decided` → 等待授权 / 结果；`session/created`(subagent) · `subagent/catalog` → 队友入列；`team/task` → 任务海图（无 Team 时回退 `todo/write`）；`agent/inbox/spliced`(agent-message) · `team/message/queued` → 鲸歌；`compaction/*` → 减压上浮；`deliverables/presented` → 记忆珍珠；`job/*` → 深潜器；`llm/retry*` → 重试提示。

## 隐私与边界

- 只读：仅监听 `session/created`、`session/event`、`session/disposed`，不写会话、不改配置、不改模型。
- 不读取 / 不转发 / 不落盘对话正文；工具参数只留工具名 + ≤28 字摘要；路径只留 basename；`assistant/message` 只取 `usage` 数字；`user/message` 只显示字数。
- 隐身模式：所有摘要替换为类型名，适合投屏 / 直播。
- 黑匣子：仅落盘已脱敏元数据到 `~/.dsh/abyssal-echo/blackbox/<session>.jsonl`（8MB 轮转，可关）。
- 设置保存于 `~/.dsh/abyssal-echo.json`，只接受已知字段、原子写入。

## 安装

把 `dsh-abyssal-echo-1.0.0.tgz` 拖进 DSH 会话并说「安装这个本地插件包」，DSH 会按包内 `INSTALL_FOR_DSH.md` 自动装配（`plugin_manager install_bundle`）。无 npm 运行时依赖、无构建脚本、无原生二进制、无外网请求。DSH 需 `^0.4.0-rc.1`（在 0.4.0-rc.2 上端到端验证）；Windows / macOS / Linux 通用。
