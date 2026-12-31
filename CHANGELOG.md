# Changelog

## 1.0.0 — 2026-12-31

首个可移植的 DSH bundle 插件版本（Host + Web Client 双半片），由 v6 单文件交互演示升级而来。同步开源：<https://github.com/QIFANAI/dsh-abyssal-echo>（全部内容原创，MIT）。

### 新增
- **实时会话数据接入（可选）**：Host 半片 `Telemetry Hub` 只读订阅 DSH 0.4 的 `session/created` / `session/event` / `session/disposed`，把真实事件折成回放大屏状态机消费的 echo 事件流：
  - `session/title` · `request/context` · `model/selection` → 任务名 / 模型 / 上下文窗口
  - `turn/start` · `step/start` · `turn/end` → 回合与步骤、收束悬挂调用
  - `tool/call` / `tool/result` → 声呐脉冲 / 回波（成功薄荷、失败珊瑚）
  - `assistant/message.usage` → token 输入/缓存/输出与上下文压力（inputTokens ÷ contextWindow）
  - `approval/asked` / `approval/decided` → 琥珀声障环与授权结果
  - `session/created`（origin=subagent）+ `subagent/catalog` → 队友鲸入列、真实子代理标签、5 槽 LRU 复用
  - `team/task` v2 → 任务海图（节点 / 依赖 / 归属 / 修订），无 Team 时回退 `todo/write`
  - `agent/inbox/spliced`(agent-message) · `team/message/queued` → 鲸歌弧线
  - `compaction/start` · `summary` · `end` → 减压上浮与压力回落估算
  - `deliverables/presented` → 记忆珍珠 / 产出浮标（最多 4 枚）
  - `job/registered` / `job/settled` → 深潜器；`llm/retry` / `llm/retry-started` → 重试提示
- **Telemetry Hub 传输**：4,096 全局环 + 每会话 4,000 echo 环、seq 幂等、SSE 120ms 合并、15s 心跳、`sinceSeq` 续传、`gap` 触发快照重同步、`focus`/`settings` 控制帧；快照含 `nowT`/`seq`/`echoEvents`。
- **屏幕实时适配层 `live.js`**：`?mode=live` 时以 Host 快照重建全部世界对象并通过 fetch-stream 消费 SSE；无事件即待命。回放模式（`?mode=replay` 或离线双击 `assets/screen.html`）完整保留 150 秒演示剧本（片头、时间轴、节拍、音效）。
- **Web Client 半片**：`shell.overlay` 悬浮入口按钮 + 同源 iframe 全屏覆盖层（关闭即卸载）；`settings.section` 设置页（实时接入 / 离线回放、跟随会话、隐私模式、入口按钮、快捷键、音效、动效、黑匣子、第二屏链接、恢复默认）；`Ctrl/⌘ + Shift + B` 全局快捷键。
- **第二屏模式**：`POST /abyssal-echo/api/ticket` 生成 5 分钟一次性票据 → `/abyssal-echo/screen?ticket=…` 换取 12 小时只读屏幕令牌（`x-ae-token`），令牌只能读快照 / SSE，不能改设置。
- **隐私**：不存正文；工具参数摘要 ≤28 字；`privacy: ghost` 隐身模式；黑匣子仅落盘脱敏元数据（8MB 轮转）。
- **设置持久化**：`~/.dsh/abyssal-echo.json` 原子写入，只接受已知字段。
- **离线冒烟**：`scripts/host-smoke.mjs` 92 项断言（零依赖）。
- UI 中文案与数据源同步：实时模式下隐藏回放时间轴、显示 LIVE 标识、任务面板/海图节点按真实任务动态重建、交付浮标按真实交付更新、模型/会话/上下文窗口随真实元数据刷新。

### 兼容性
- 要求 DSH `^0.4.0-rc.1`；在 Windows 11 + DSH 0.4.0-rc.2（桌面版运行时 Node 24.22.3）上构建并验证。
- Windows / macOS / Linux 通用：仅使用 Node 内置模块与浏览器标准 API。

### 验证记录
- `node scripts/host-smoke.mjs` → `92 passed, 0 failed · HOST SMOKE OK`。
- 离线回放（无头 Chrome，`assets/screen.html?nointro=1`）：启动 0 控制台错误，`seek(51.2)` 进入 approval 阶段、33 calls。
- 实时模式（无头 Chrome + 真实 Telemetry Hub 事件脚本）：快照 + SSE 连接成功，阶段依次经历 授权通过 → 减压上浮 → 交付完成 → 推理中 → 调用工具，任务行/海图节点/交付浮标/黑匣子/回波流全部来自事件；0 控制台错误。
- DSH Web 宿主端到端（Windows 11 + DSH 0.4.0-rc.2，`dsh plugin --profile ae-web add dsh-abyssal-echo-1.0.0.tgz` + `dsh --profile ae-web --no-open --port 3191`）：入口按钮出现；覆盖层 iframe 以 live 模式连接 SSE；真实会话「只回复 OK」（seq 7）与「调用 pwsh 执行 Get-Date」（seq 15：tool/call、job/registered→settled、tool/result 4.0s、usage、turn/end）驱动黑匣子 / 回波流 / 后台任务 / 任务名 / 模型芯片；覆盖层内「切到回放」→ `dataSource: replay` 并载入 150 秒回放（seek 51.2 → approval / 33 calls）→「接入实时」恢复；设置页渲染并写入 `privacy: ghost` 后恢复；第二屏票据在全新无 Cookie 浏览器上下文以 token 连接 live 成功，票据复用 403，无 Cookie POST settings 401；全程 0 控制台错误。测试 profile / 设置 / 黑匣子 / 测试会话已清理。
