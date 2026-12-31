/* =====================================================================
   ABYSSAL ECHO v4 · DATA & NARRATIVE CORE
   DSH 0.4 event-shaped replay script, state machine, world layout.
   ===================================================================== */
(function () {
  'use strict';

  /* ---------------------------- 基础工具 ---------------------------- */
  const pad2 = n => String(n).padStart(2, '0');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInOut = t => { t = clamp(t, 0, 1); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const frac = x => x - Math.floor(x);
  function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return frac(s); }
  let _seed = 20261228;
  function rnd() { _seed = (_seed * 1664525 + 1013904223) >>> 0; return _seed / 4294967296; }
  const fmtInt = n => Math.round(n).toLocaleString('en-US');
  const fmtK = n => { n = Number(n) || 0; if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k'; return String(Math.round(n)); };
  const fmtClock = t => { t = Math.max(0, t); return pad2(Math.floor(t / 60)) + ':' + pad2(Math.floor(t % 60)); };
  const fmtEventTime = t => pad2(Math.floor(t / 60)) + ':' + (t % 60).toFixed(2).padStart(5, '0');
  const rgba = (rgb, a) => 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (Math.round(a * 1000) / 1000) + ')';
  const mixRgb = (a, b, t) => [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
  const hexToRgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ---------------------------- 剧本常量 ---------------------------- */
  const DURATION = 150;
  /* v7 live: these three are mutable so the live adapter can paint real session metadata. */
  let MISSION = '给 DSH 做一个 Agent 作战大屏插件';
  let SESSION_ID = '0x7E2-A';
  let MODEL_NAME = 'DeepSeek-V4.1-Flash-1214';
  const liveInfo = { ctxWindow: 128000, pressure: 0, liveSince: 0, session: '' };
  /* Live sessions have no scripted 113.2s delivery moment; the window starts at the real deliveredAt. */
  function deliveryStart(st) { return st.live ? (st.deliveredAt || 0) : 113.2; }
  function deliveryActive(st, t) { const s = deliveryStart(st); return s > 0 && t >= s && t < s + 6.0; }

  const AGENTS = {
    kun:       { cn:'鲲',     en:'KUN',       role:'ROOT',   roleCn:'主代理',     color:'#a8ebff', rgb:[168,235,255], spawn:0,    model:'DeepSeek-V4.1-Flash-1214', effort:'MAX',  desc:'总览全局 · 分派任务 · 整合交付' },
    surveyor:  { cn:'测绘员', en:'SURVEYOR',  role:'FORK',   roleCn:'侦察子代理', color:'#5be8ff', rgb:[91,232,255],  spawn:5.2,  model:'DeepSeek-V4.1-Flash',      effort:'HIGH', desc:'调研 DSH 0.4 事件总线与插件形态' },
    architect: { cn:'设计师', en:'ARCHITECT', role:'DESIGN', roleCn:'视觉队友',   color:'#a595ff', rgb:[165,149,255], spawn:29.5, model:'DeepSeek-V4.1-Flash',      effort:'HIGH', desc:'主题「深渊回响」与视觉规范' },
    builder:   { cn:'工匠',   en:'BUILDER',   role:'BUILD',  roleCn:'工程队友',   color:'#ffbe6a', rgb:[255,190,106], spawn:31.1, model:'DeepSeek-V4.1-Flash',      effort:'HIGH', desc:'Host / Client 工程实现' },
    auditor:   { cn:'验潮员', en:'AUDITOR',   role:'QA',     roleCn:'质检队友',   color:'#5af2c4', rgb:[90,242,196],  spawn:34.6, model:'DeepSeek-V4.1-Flash',      effort:'HIGH', desc:'冒烟 / 压测 / 回归' },
    scribe:    { cn:'记录员', en:'SCRIBE',    role:'DOCS',   roleCn:'文档队友',   color:'#ff86ad', rgb:[255,134,173], spawn:33.7, model:'DeepSeek-V4.1-Flash',      effort:'HIGH', desc:'黑匣子回放 / README' },
  };
  const AGENT_IDS = ['kun', 'surveyor', 'architect', 'builder', 'auditor', 'scribe'];
  const SUB_IDS = ['surveyor', 'architect', 'builder', 'auditor', 'scribe'];

  const FAM = {
    READ:  { name:'READ',  cn:'读取', color:'#5be8ff', rgb:[91,232,255],  tools:['read','grep','glob'],                       bearing:302 },
    EXEC:  { name:'EXEC',  cn:'执行', color:'#ffd66b', rgb:[255,214,107], tools:['bash','pwsh'],                              bearing:26 },
    WRITE: { name:'WRITE', cn:'写入', color:'#ffbe6a', rgb:[255,190,106], tools:['write','edit'],                             bearing:112 },
    WEB:   { name:'WEB',   cn:'检索', color:'#a595ff', rgb:[165,149,255], tools:['web_search','web_fetch'],                   bearing:164 },
    TEAM:  { name:'TEAM',  cn:'协作', color:'#ff86ad', rgb:[255,134,173], tools:['send_message','team_task','todo_write','wait_agent'], bearing:246 },
    AGENT: { name:'AGENT', cn:'代理', color:'#e8f8ff', rgb:[232,248,255], tools:['subagent_spawn','subagent_fork'],           bearing:338 },
    OUT:   { name:'OUT',   cn:'交付', color:'#5af2c4', rgb:[90,242,196],  tools:['deliver','deliverables'],                   bearing:74 },
  };
  const FAM_KEYS = ['READ', 'EXEC', 'WRITE', 'WEB', 'TEAM', 'AGENT', 'OUT'];
  const TOOL_FAM = {};
  for (const k of FAM_KEYS) for (const tl of FAM[k].tools) TOOL_FAM[tl] = k;

  const TASK_DEFS = [
    { id:'T1', short:'事件总线调研',   title:'拆解 DSH 0.4 事件总线与插件形态',       owner:'surveyor',  deps:[],                     created:5.8,  start:5.9,   end:22.4,  desc:'确认 session/event 载荷形状、Team 任务板与插件入口，输出事件映射表。' },
    { id:'T2', short:'主题与视觉规范', title:'定主题「深渊回响」与视觉规范',           owner:'architect', deps:['T1'],                 created:28.15,start:29.65, end:44.6,  desc:'确立深海声呐 × 鲸群的视觉母题，锁定色彩、字体、动效与构图规则。' },
    { id:'T3', short:'Telemetry Hub',  title:'Host：Telemetry Hub / SSE / 路由',      owner:'builder',   deps:['T1'],                 created:29.95,start:37.0,  end:63.0,  desc:'只读订阅会话事件，4,096 环形缓冲，SSE 120ms 合并与断线续传。' },
    { id:'T4', short:'声呐渲染引擎',   title:'声呐渲染引擎：鲸体 / 球面 / 回波',       owner:'architect', deps:['T2'],                 created:31.55,start:45.2,  end:57.6,  desc:'三维全息鲸体、声呐穹顶、GPU 粒子与真实泛光后期。' },
    { id:'T5', short:'Client 覆盖层',  title:'Client：全屏覆盖层 / 设置页 / 入口',     owner:'builder',   deps:['T3'],                 created:31.95,start:63.6,  end:73.8,  desc:'DSH 内全屏覆盖层，设置入口与快捷键，不额外占用模型上下文。' },
    { id:'T6', short:'黑匣子回放',     title:'黑匣子回放 & README',                   owner:'scribe',    deps:['T3'],                 created:32.35,start:77.6,  end:85.2,  desc:'事件元数据环形存档、时间轴回放与安装说明。' },
    { id:'T7', short:'冒烟与压测',     title:'冒烟测试 & 性能压测',                   owner:'auditor',   deps:['T3','T4','T5','T6'],  created:32.75,start:85.8,  end:108.2, desc:'六场景冒烟、1366→4K 性能扫频、4× CPU 降速与断线重连回归。' },
    { id:'T8', short:'总装交付',       title:'总装验收 & 发布交付',                   owner:'kun',       deps:['T7'],                 created:33.65,start:108.8, end:113.8, desc:'复核压测结论，打包插件，点亮四枚交付浮标。' },
  ];
  const TASK_SHORT = {};
  for (const d of TASK_DEFS) TASK_SHORT[d.id] = d.short;

  const DELIVERABLES = [
    { name:'abyssal-echo-0.1.0.dshpkg', meta:'128 KB · 插件包', short:'插件包' },
    { name:'深渊回响_交互演示.html',     meta:'单文件 · 离线',   short:'交互演示' },
    { name:'主题概念片_1080p.mp4',       meta:'0:42 · 30 fps',   short:'概念片' },
    { name:'主题概念板.png',             meta:'2560×1440',       short:'概念板' },
  ];

  /* ---------------------------- 剧本事件 ---------------------------- */
  const EV = []; const CALLS = []; let CALL_SEQ = 0; const CALL_BY_ID = {};
  function add(t, type, data) { EV.push(Object.assign({ t: t, type: type }, data || {})); }
  function callAt(t0, agent, tool, label, dur, ok) {
    const id = 'c' + (++CALL_SEQ);
    const fam = TOOL_FAM[tool] || 'EXEC';
    const c = { id: id, idx: CALL_SEQ, t0: t0, t1: t0 + dur, agent: agent, tool: tool, fam: fam, label: label, ok: ok !== false };
    CALLS.push(c); CALL_BY_ID[id] = c;
    add(t0, 'tool/call', { agent: agent, tool: tool, id: id, label: label });
    add(t0 + dur, 'tool/result', { agent: agent, tool: tool, id: id, label: label, ok: c.ok, dur: dur });
    return c;
  }
  function msgAt(t, from, to, text) { add(t, 'message', { from: from, to: to, text: text }); }
  function taskAt(t, def, state, rev) { add(t, 'task', { id: def.id, title: def.title, owner: def.owner, deps: def.deps, state: state, rev: rev }); }

  function buildScript() {
    /* ---------- TURN 1 · 侦察 ---------- */
    msgAt(2.6, 'user', 'kun', '给 DSH 写一个 Agent 作战大屏插件。主题你来定，要能打。');
    add(2.75, 'turn/start', { turn: 1 });
    add(3.05, 'step/start', { turn: 1, step: 1 });
    callAt(4.2, 'kun', 'subagent_spawn', 'spawn 测绘员 · 调研 DSH 0.4 插件与事件', 1.1);
    add(5.2, 'spawn', { agent: 'surveyor' });
    taskAt(5.8, TASK_DEFS[0], 'pending', 1);
    taskAt(6.0, TASK_DEFS[0], 'in_progress', 2);

    callAt(6.5, 'surveyor', 'read',  'plugin-kit/README.md · apply(ctx) 入口', 1.2);
    callAt(8.1, 'surveyor', 'bash',  'asar list @deepseek-ai · 12,819 files', 2.4);
    callAt(10.9, 'surveyor', 'grep', 'session/event 声明点 · 6 处', 1.6);
    callAt(12.9, 'surveyor', 'read', 'dsh-session/known-event-types.ts · 60 类', 1.4);
    callAt(14.7, 'surveyor', 'read', 'dsh-agent-team/README.zh.md · 任务板', 1.6);
    callAt(16.7, 'surveyor', 'bash',  'grep team/task · payload schema v2', 1.8);
    callAt(18.9, 'surveyor', 'pwsh',  'asset budget · index.html 46KB', 1.2);
    callAt(20.5, 'surveyor', 'read',  'dsh-host-webserver · 路由默认 auth=required', 1.2);
    msgAt(21.9, 'surveyor', 'kun', '调研完成：0.4 事件表 60 类，Team 任务板可读，走 session/event');
    taskAt(22.4, TASK_DEFS[0], 'completed', 4);
    add(22.8, 'turn/end', { reason: 'completed' });
    msgAt(25.0, 'kun', 'surveyor', '待命，保持在线');

    /* ---------- TURN 2 · 并行设计 & 构建 ---------- */
    msgAt(27.2, 'user', 'kun', '按这个方案开干：四路并行，底价授权你定，不用问我。');
    add(27.4, 'turn/start', { turn: 2 });
    add(27.65, 'step/start', { turn: 2, step: 1 });
    callAt(28.2, 'kun', 'team_task', '认领 T2「定主题」→ 设计师', 0.4);
    callAt(28.8, 'kun', 'subagent_spawn', 'spawn 设计师 · 主题与视觉规范', 1.0);
    add(29.5, 'spawn', { agent: 'architect' });
    taskAt(29.65, TASK_DEFS[1], 'in_progress', 2);
    callAt(29.95, 'kun', 'team_task', '创建 T3：Host → 工匠', 0.35);
    taskAt(29.98, TASK_DEFS[2], 'pending', 1);
    callAt(30.45, 'kun', 'subagent_spawn', 'spawn 工匠 · Host / Client 工程', 1.0);
    add(31.1, 'spawn', { agent: 'builder' });
    callAt(31.5, 'kun', 'team_task', '创建 T4：声呐渲染引擎 → 设计师', 0.35);
    taskAt(31.55, TASK_DEFS[3], 'pending', 1);
    callAt(31.95, 'kun', 'team_task', '创建 T5：Client 覆盖层 → 工匠', 0.35);
    taskAt(31.98, TASK_DEFS[4], 'pending', 1);
    callAt(32.4, 'kun', 'team_task', '创建 T6：黑匣子回放 → 记录员', 0.35);
    taskAt(32.43, TASK_DEFS[5], 'pending', 1);
    callAt(32.8, 'kun', 'team_task', '创建 T7：冒烟 & 压测 → 验潮员', 0.35);
    taskAt(32.83, TASK_DEFS[6], 'pending', 1);
    callAt(33.2, 'kun', 'subagent_spawn', 'spawn 记录员 · 黑匣子 / 文档', 0.9);
    add(33.7, 'spawn', { agent: 'scribe' });
    callAt(33.8, 'kun', 'team_task', '创建 T8：总装验收 → 鲲', 0.35);
    taskAt(33.65, TASK_DEFS[7], 'pending', 1);
    callAt(34.2, 'kun', 'subagent_spawn', 'spawn 验潮员 · 冒烟 / 压测', 0.9);
    add(34.6, 'spawn', { agent: 'auditor' });
    msgAt(34.9, 'kun', 'architect', '主题先行：深海声呐 × 鲸群，气质要冷、要真');
    msgAt(35.15, 'kun', 'builder', 'Host 先写：Telemetry Hub + SSE 120ms 合并');
    msgAt(35.4, 'kun', 'scribe', '准备黑匣子回放，等 Host 接口稳定');
    msgAt(35.65, 'kun', 'auditor', '先写压测脚本：4× CPU 降速 + 断线重连');
    add(36.0, 'step/start', { turn: 2, step: 2 });

    /* 设计师 */
    callAt(36.6, 'architect', 'read', '调研简报 · 事件表 / 插件形态', 1.0);
    callAt(38.0, 'architect', 'web_search', '声呐 HUD · 深海鲸群 · 生物荧光 参考', 2.2);
    callAt(41.0, 'architect', 'write', 'theme.tokens.json · 深渊 4 色域', 1.6);
    callAt(43.2, 'architect', 'edit', 'palette：发射率 & 字号阶梯', 1.0);
    taskAt(44.6, TASK_DEFS[1], 'completed', 3);
    msgAt(44.8, 'architect', 'kun', '视觉规范 v1：鲸体点云 / 4 色域 / 12 条事件映射');
    taskAt(45.2, TASK_DEFS[3], 'in_progress', 2);

    /* 工匠 */
    callAt(37.2, 'builder', 'read', 'dsh-host-webserver README · auth / SSE', 1.2);
    callAt(38.8, 'builder', 'write', 'index.js · apply(ctx) 事件订阅', 1.8);
    callAt(41.0, 'builder', 'write', 'telemetry-hub.mjs · 4,096 环缓冲', 1.6);
    callAt(43.0, 'builder', 'write', 'sse.mjs · 120ms 合并 + 15s 心跳', 1.8);
    callAt(45.4, 'builder', 'bash', 'node --test host.test.mjs · 18 passed', 2.2);
    callAt(48.0, 'builder', 'write', 'client.js · 全屏覆盖层入口', 2.0);
    add(50.6, 'approval/asked', { agent: 'builder', text: 'bash: pnpm build（写入 dist/，14 个文件）' });
    add(55.0, 'approval/decided', { agent: 'builder', allow: true, text: 'bash: pnpm build' });
    callAt(55.2, 'builder', 'bash', 'pnpm build · 14 files → dist/', 3.0);
    callAt(58.8, 'builder', 'write', 'settings.section · 隐私 / 动效 / 入口', 1.4);
    callAt(60.6, 'builder', 'bash', 'node --test · 24 passed', 2.0);
    taskAt(63.0, TASK_DEFS[2], 'completed', 6);
    msgAt(63.2, 'builder', 'kun', 'Host 完工：/abyssal-echo/stream SSE + snapshot');
    taskAt(63.6, TASK_DEFS[4], 'in_progress', 2);

    /* 设计师 · 渲染引擎 */
    callAt(46.0, 'architect', 'write', 'sonar-sphere.js · 极坐标声呐穹顶', 1.8);
    callAt(48.0, 'architect', 'write', 'whale-pointcloud.js · 2,400 粒子', 1.6);
    callAt(49.8, 'architect', 'bash', 'bench canvas 1920×1080 · 10k pts', 2.2);
    callAt(52.4, 'architect', 'edit', 'echo choreography · 脉冲 / 回波 / 鲸歌', 1.4);
    msgAt(54.2, 'architect', 'builder', '共享 palette token，DPR 上限 1.75');
    callAt(55.0, 'architect', 'write', 'reduce-motion 降级路径', 1.2);
    callAt(56.4, 'architect', 'bash', 'check bundle size · 46KB gz', 1.0);
    taskAt(57.6, TASK_DEFS[3], 'completed', 5);
    msgAt(57.8, 'architect', 'kun', '渲染引擎 v1 完工：单文件 0 依赖，1920×1080 60fps');

    /* 根代理继续 */
    add(64.0, 'step/start', { turn: 2, step: 3 });
    callAt(64.4, 'kun', 'todo_write', '收拢：Client → 回放 → 压测 → 交付', 0.6);
    callAt(64.6, 'builder', 'bash', 'pnpm test · sse reconnect', 2.4, false);
    callAt(67.4, 'builder', 'read', '测试输出 · 2 failed（sse 重连泄漏）', 0.9);
    callAt(68.8, 'builder', 'edit', 'sse.mjs：abort 清理 + 幂等 seq', 1.6);
    add(69.0, 'job/registered', { id: 'bg1', label: 'vite build --watch · bg#1' });
    callAt(70.8, 'builder', 'bash', 'pnpm test · 24 passed', 2.0);
    add(71.0, 'llm/retry', { agent: 'kun', text: '429 rate limit · 1.2s 退避' });
    add(71.6, 'llm/retry-started', { agent: 'kun' });
    msgAt(73.2, 'builder', 'auditor', 'Client 可测：构建 24/24 过，SSE 已修');
    taskAt(73.8, TASK_DEFS[4], 'completed', 5);

    /* 减压上浮 · 上下文压缩 */
    add(74.0, 'compaction/start', { from: 92, to: 34, dur: 3.4 });
    add(77.4, 'compaction/end', { from: 92, to: 34, summary: '3 轮 → 1 摘要 · 释放 58% 窗口' });
    taskAt(77.6, TASK_DEFS[5], 'in_progress', 2);

    /* 记录员 */
    callAt(78.2, 'scribe', 'read', 'blackbox.schema.json · 事件环格式', 1.1);
    callAt(79.8, 'scribe', 'write', 'replay.mjs · 时间轴 / 拖拽 / 4× 速', 1.7);
    callAt(82.0, 'scribe', 'write', 'README.md · 安装 / 权限 / 事件映射', 1.5);
    callAt(83.8, 'scribe', 'bash', 'docs snippets check · 12/12', 1.2);
    taskAt(85.2, TASK_DEFS[5], 'completed', 5);
    msgAt(85.4, 'scribe', 'kun', 'README + 黑匣子回放完稿 · 事件 63 条 / 4.2KB');

    add(79.0, 'step/start', { turn: 2, step: 4 });
    callAt(80.2, 'kun', 'web_search', 'Canvas2D 10k 粒子 · 性能基线', 1.8);
    callAt(82.6, 'kun', 'read', 'index.html · 当前原型复核', 1.0);
    taskAt(85.8, TASK_DEFS[6], 'in_progress', 2);

    /* 验潮员 */
    callAt(86.2, 'auditor', 'bash', 'smoke × 6 场景 · pass 6/6', 2.2);
    callAt(88.8, 'auditor', 'pwsh', 'perf sweep 1366 → 4K · avg 58.6fps', 2.6);
    callAt(91.8, 'auditor', 'pwsh', 'CPU throttle 4× · P95 16.9ms', 2.2);
    add(86.6, 'step/start', { turn: 2, step: 5 });
    callAt(87.2, 'kun', 'pwsh', '体积预算 du -sh · < 400KB', 1.4);
    callAt(94.4, 'auditor', 'edit', 'e2e：SSE 断线重连用例', 1.2);
    msgAt(95.0, 'auditor', 'builder', '发现：SSE 重连后重复计数（泄漏 1 订阅）');
    callAt(95.4, 'builder', 'edit', 'sse.mjs：close(abort) 释放订阅', 1.4);
    callAt(97.2, 'builder', 'bash', 'pnpm test -- sse · pass', 1.4);
    callAt(98.8, 'auditor', 'bash', 'pnpm e2e · 14/14 pass', 2.0);
    add(99.4, 'step/start', { turn: 2, step: 6 });
    callAt(100.0, 'kun', 'bash', 'git status --short · 9 files', 0.9);
    add(101.0, 'approval/asked', { agent: 'builder', text: 'pwsh: 递归清理 tmp/（测试产物，不可逆）' });
    add(102.4, 'approval/decided', { agent: 'builder', allow: false, text: 'pwsh: 递归清理 tmp/' });
    callAt(102.8, 'auditor', 'bash', '清理：仅删除 *.tmp.png 临时帧', 1.0);
    callAt(104.2, 'auditor', 'pwsh', 'fps under 4× throttle · 51.2', 2.2);
    callAt(106.6, 'auditor', 'write', 'perf-report.md · 58.6fps / 182MB', 1.2);
    taskAt(108.2, TASK_DEFS[6], 'completed', 6);
    msgAt(108.4, 'auditor', 'kun', '压测通过：58.6fps / P95 16.9ms / 182MB / 0 泄漏');
    taskAt(108.8, TASK_DEFS[7], 'in_progress', 2);

    /* 总装 · 交付 */
    add(106.8, 'step/start', { turn: 2, step: 7 });
    callAt(109.2, 'kun', 'read', 'perf-report.md · 复核压测结论', 0.9);
    callAt(110.4, 'kun', 'bash', 'tar -czf abyssal-echo-0.1.0.dshpkg', 1.8);
    callAt(112.4, 'kun', 'deliver', '交付：插件包 / 演示 / 视频 / 海报', 1.0);
    add(113.2, 'deliverables/presented', { items: DELIVERABLES });
    taskAt(113.8, TASK_DEFS[7], 'completed', 4);
    add(114.0, 'job/settled', { id: 'bg1', label: 'vite build --watch' });
    add(114.6, 'turn/end', { reason: 'completed' });
  }
  buildScript();

  /* 用量 ticks（DSH token-meter 投影形状） */
  (function genUsage() {
    const weights = { kun: .42, surveyor: .09, architect: .14, builder: .17, auditor: .11, scribe: .07 };
    const ids = Object.keys(weights);
    function pick(t) {
      const pool = ids.filter(id => t >= AGENTS[id].spawn + 0.3); let tot = 0;
      for (const id of pool) tot += weights[id];
      let r = rnd() * tot, acc = 0;
      for (const id of pool) { acc += weights[id]; if (r <= acc) return id; }
      return pool[pool.length - 1] || 'kun';
    }
    for (let t = 3.3; t < 113.0; t += 2.15) {
      if (t < 5.0) continue;
      if (t >= 74.0 && t < 77.4) continue;
      if (t > 22.6 && t < 27.2) continue;
      const late = t > 45 ? 1.12 : 1.0;
      const tin = Math.round((21000 + rnd() * 31000) * late);
      const cache = Math.round(tin * (0.80 + rnd() * 0.12));
      const out = Math.round((1500 + rnd() * 6000) * late);
      const tt = t + rnd() * 0.15;
      add(tt, 'usage', { agent: pick(tt), in: tin - cache, cache: cache, out: out });
    }
  })();
  EV.sort((a, b) => a.t - b.t);

  /* 上下文压力关键帧（%） */
  const CTX_KEYS = [
    [0, 12], [2.6, 12], [10, 21], [20, 36], [27.4, 40], [36, 49], [46, 64], [55, 73], [62, 79], [68, 86], [73.99, 92],
    [74.0, 92], [77.4, 34], [80, 37], [90, 45], [100, 54], [110, 61], [118, 62], [150, 62],
  ];
  function pressureAt(t) {
    if (t <= CTX_KEYS[0][0]) return CTX_KEYS[0][1];
    for (let i = 0; i < CTX_KEYS.length - 1; i++) {
      const a = CTX_KEYS[i], b = CTX_KEYS[i + 1];
      if (t >= a[0] && t <= b[0]) { if (b[0] === a[0]) return b[1]; return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0])); }
    }
    return CTX_KEYS[CTX_KEYS.length - 1][1];
  }
  const COMPACT_FROM = 74.0, COMPACT_TO = 77.4, COMPACT_DUR = 3.4;
  function compactionEnv(t) {
    if (t < COMPACT_FROM || t > COMPACT_TO) return 0;
    const a = t - COMPACT_FROM;
    return Math.sin(Math.PI * clamp(a / COMPACT_DUR, 0, 1));
  }
  const BEATS = [
    { t: 2.6, label: '任务' }, { t: 28.8, label: '派单' }, { t: 50.6, label: '授权' },
    { t: 64.6, label: '异常' }, { t: 74.0, label: '减压' }, { t: 100.4, label: '复核' },
    { t: 112.4, label: '交付' },
  ];

  /* ---------------------------- 运行状态 ---------------------------- */
  function newState() {
    const st = {
      live: !!(window.EchoData && window.EchoData.live),
      agents: {}, tasks: {}, msgs: [], logs: [], jobs: [], deliverables: [], deliveredAt: 0,
      turn: 0, step: 0, turnActive: false, turnStart: 0, stepStart: 0,
      tokens: { in: 0, cache: 0, out: 0 }, tools: 0, errors: 0, messages: 0,
      approval: null, compaction: null, compactions: 0, lastCompact: null,
      doneAt: 0, status: 'AWAITING', title: '', applied: 0, eventCount: 0,
    };
    for (const id of AGENT_IDS) st.agents[id] = { spawned: false, call: null, lastT: -99, tokens: 0, tools: 0, lastAct: '', lastActT: -99 };
    return st;
  }
  function applyEvent(st, e) {
    st.eventCount++;
    const ag = e.agent && st.agents[e.agent] ? st.agents[e.agent] : null;
    switch (e.type) {
      case 'turn/start': st.turn = e.turn; st.step = 0; st.turnActive = true; st.turnStart = e.t; st.doneAt = 0; break;
      case 'step/start': st.step = e.step; st.stepStart = e.t; break;
      case 'tool/call': st.tools++; if (ag) { ag.tools++; ag.call = e.id; ag.lastT = e.t; ag.lastAct = e.tool + ' · ' + e.label; ag.lastActT = e.t; } break;
      case 'tool/result': if (ag && ag.call === e.id) { ag.call = null; ag.lastT = e.t; } if (!e.ok) st.errors++; break;
      case 'spawn': { const a = st.agents[e.agent]; a.spawned = true; a.lastT = e.t; a.lastAct = '入列 · ' + AGENTS[e.agent].desc; a.lastActT = e.t; break; }
      case 'task': {
        const prev = st.tasks[e.id];
        st.tasks[e.id] = { id: e.id, title: e.title, owner: e.owner, deps: e.deps, state: e.state, rev: e.rev, created: prev ? prev.created : e.t, updated: e.t };
        const ao = st.agents[e.owner]; if (ao && ao.spawned) { ao.lastT = e.t; ao.lastAct = 'task_update · ' + e.id + ' → ' + e.state; ao.lastActT = e.t; }
        break;
      }
      case 'message':
        st.msgs.push(e); st.messages++; if (st.msgs.length > 80) st.msgs.splice(0, st.msgs.length - 80);
        if (e.from !== 'user' && st.agents[e.from]) { st.agents[e.from].lastT = e.t; st.agents[e.from].lastAct = 'send_message → ' + (AGENTS[e.to] ? AGENTS[e.to].cn : '用户') + ' · ' + e.text; st.agents[e.from].lastActT = e.t; }
        if (st.agents[e.to]) st.agents[e.to].lastT = Math.max(st.agents[e.to].lastT, e.t - 3.2);
        break;
      case 'usage': st.tokens.in += e.in; st.tokens.cache += e.cache; st.tokens.out += e.out; if (ag) { ag.tokens += e.in + e.out; ag.lastT = Math.max(ag.lastT, e.t - 2); } break;
      case 'approval/asked': st.approval = { agent: e.agent, text: e.text, t: e.t, status: 'pending', decidedT: 0 }; break;
      case 'approval/decided': if (st.approval) { st.approval.status = e.allow ? 'allow' : 'deny'; st.approval.decidedT = e.t; } break;
      case 'compaction/start': st.compaction = { t: e.t, from: e.from, to: e.to, dur: e.dur }; st.compactions++; break;
      case 'compaction/end': st.lastCompact = { t: e.t, from: e.from, to: e.to, summary: e.summary }; break;
      case 'deliverables/presented': st.deliverables = e.items || []; st.deliveredAt = e.t; break;
      case 'job/registered': st.jobs.push({ id: e.id, label: e.label, state: 'running', t: e.t }); if (st.jobs.length > 8) st.jobs.splice(0, st.jobs.length - 8); break;
      case 'job/settled': { const j = st.jobs.find(x => x.id === e.id); if (j) { j.state = 'settled'; j.t2 = e.t; } break; }
      case 'turn/end': st.turnActive = false; if (e.reason === 'completed') { st.doneAt = e.t; st.status = 'DONE'; } break;
      default: break;
    }
  }
  let S = newState();
  function resetStateTo(t) { S = newState(); let i = 0; while (i < EV.length && EV[i].t <= t) { applyEvent(S, EV[i]); i++; } S.applied = i; return S; }
  function advanceTo(t) {
    while (S.applied < EV.length && EV[S.applied].t <= t) { applyEvent(S, EV[S.applied]); S.applied++; }
  }
  function getState() { return S; }

  /* ---------------------------- 阶段推导 ---------------------------- */
  function currentPhase(st, t) {
    const ap = st.approval;
    if (ap && ap.status === 'pending') return { key: 'approval', main: '等待授权', en: 'AUTHORIZATION GATE', sub: (ap.agent ? AGENTS[ap.agent].cn + ' · ' : '') + ap.text, color: '#ffc06b', glyph: '⬡' };
    if (ap && ap.status !== 'pending' && ap.decidedT && t - ap.decidedT < 1.8) return { key: 'decision', main: ap.status === 'allow' ? '授权通过' : '授权拒绝', en: ap.status === 'allow' ? 'APPROVED · PROCEED' : 'DENIED · FALLBACK', sub: ap.text, color: ap.status === 'allow' ? '#5af2c4' : '#ff6f91', glyph: ap.status === 'allow' ? '✓' : '✕' };
    if (st.compaction && t >= st.compaction.t && t < st.compaction.t + st.compaction.dur) return { key: 'compact', main: '减压上浮', en: 'BALLAST BLOW · COMPACTION', sub: '压缩历史 → 摘要 · 释放 ' + (st.compaction.from - st.compaction.to) + '% 上下文压力', color: '#b9f1ff', glyph: '↑' };
    let bad = null;
    for (const c of CALLS) { if (!c.ok && t >= c.t1 && t < c.t1 + 2.15) { if (!bad || c.t1 > bad.t1) bad = c; } }
    if (bad) return { key: 'anomaly', main: '异常捕获 · 自动恢复', en: 'ANOMALY · RECOVERING', sub: AGENTS[bad.agent].cn + ' · ' + bad.tool + ' 异常退出 1 · 正在回退 / 重试', color: '#ff6f91', glyph: '!' };
    const now = t + 1e-6;
    let act = null;
    for (const c of CALLS) { if (c.t0 <= now && now < c.t1) { if (!act || c.t0 > act.t0) act = c; } }
    if (act) { const f = FAM[act.fam]; return { key: 'tool', main: '调用工具', en: 'TOOL CALL', sub: AGENTS[act.agent].cn + ' ' + AGENTS[act.agent].en + ' · ' + act.tool + ' · ' + act.label, color: f.color, glyph: '◈' }; }
    if (deliveryActive(st, t)) return { key: 'delivery', main: '交付完成', en: 'DELIVERABLES DEPLOYED', sub: (st.deliverables && st.deliverables.length ? st.deliverables.length : 4) + ' 枚产出浮标点亮 · 编队收束 · 任务完成', color: '#5af2c4', glyph: '✦' };
    if (st.turnActive) return { key: 'think', main: '推理中', en: 'THINKING', sub: '回合 ' + pad2(st.turn) + ' · 步骤 ' + pad2(st.step) + ' · 等待模型流 / 工具结果', color: '#a8ebff', glyph: '◌' };
    return { key: 'idle', main: '待命', en: 'AWAITING INPUT', sub: '声呐静默值守 · 等待下一个任务', color: '#7fa9c9', glyph: '◉' };
  }
  function energyOf(ph) { return ({ idle: .22, think: .8, tool: .95, approval: .38, decision: .5, compact: 1.35, anomaly: 1.05, delivery: .75 }[ph.key] || .4); }
  function agentPhase(st, id, t) {
    const a = st.agents[id];
    if (t < AGENTS[id].spawn) return { key: 'unspawned', txt: '未入列', color: '#5f829f' };
    if (st.approval && st.approval.status === 'pending' && st.approval.agent === id) return { key: 'approval', txt: '等待授权', color: '#ffc06b' };
    if (a.call && CALL_BY_ID[a.call]) { const c = CALL_BY_ID[a.call]; return { key: 'tool', txt: '调用 ' + c.tool, color: FAM[c.fam].color }; }
    if (st.compaction && t >= st.compaction.t && t < st.compaction.t + st.compaction.dur) return { key: 'compact', txt: '减压上浮', color: '#b9f1ff' };
    if (id === 'kun') {
      if (deliveryActive(st, t)) return { key: 'done', txt: '交付完成', color: '#5af2c4' };
      if (st.turnActive) return { key: 'think', txt: '推理中', color: '#a8ebff' };
      return { key: 'idle', txt: '待命', color: '#7fa9c9' };
    }
    if (t - a.lastT < 6.0) return { key: 'think', txt: '思考中', color: '#a8ebff' };
    return { key: 'idle', txt: '待命', color: '#7fa9c9' };
  }

  /* ---------------------------- 世界坐标布局 ---------------------------- */
  const WORLD = {
    sonarCenter: [0.05, 0.10, 0],
    whaleCenter: [0.05, 0.10, 0],
    floorY: -1.25,
    domeCenter: [0, -0.95, 0],
    domeRadius: 2.82,
    agent: {
      surveyor:  [-1.78, 1.12, 0.55],
      architect: [-0.22, 1.46, -1.02],
      scribe:    [1.30, 0.98, -1.20],
      builder:   [-1.58, -0.48, 0.92],
      auditor:   [1.86, -0.46, 0.56],
    },
    task: {
      T1: [-2.70, 0.42], T2: [-1.55, 1.00], T3: [-1.78, -0.48], T4: [-0.42, 0.88],
      T5: [-0.38, -0.74], T6: [0.55, 1.32], T7: [1.38, -0.02], T8: [2.58, 0.58],
    },
    formation: {
      kun:       { pos: [ 0.08,  0.16,  0.00], scale: 0.80, heading: -0.10, phase: 0.0 },
      surveyor:  { pos: [-2.70,  0.66, -0.68], scale: 0.50, heading: -0.28, phase: 1.3 },
      architect: { pos: [ 2.62,  0.64, -0.80], scale: 0.50, heading:  0.12, phase: 2.2 },
      builder:   { pos: [-1.70, -0.64,  0.92], scale: 0.46, heading: -0.18, phase: 3.7 },
      auditor:   { pos: [ 1.74, -0.62,  0.95], scale: 0.46, heading:  0.06, phase: 4.9 },
      scribe:    { pos: [ 0.00, -1.08,  0.95], scale: 0.44, heading:  0.08, phase: 5.8 },
    },
  };
  function agentWorld(id) { return id === 'kun' ? WORLD.whaleCenter.slice() : WORLD.agent[id].slice(); }
  function taskWorld(id) { const p = WORLD.task[id]; return [p[0], 0.16, p[1]]; }
  function taskBase(id) { const p = WORLD.task[id]; return [p[0], 0, p[1]]; }
  /* ---- v6: body-surface anchors. u = 0 tail → 1 head, th = 0 spine, +z flank positive. ---- */
  const ANCHOR_SPEC = {
    relay:    { u: 0.58, th: 0.00 },
    heart:    { u: 0.775, th: 1.12 },
    surveyor: { u: 0.93, th: 0.50 },
    architect:{ u: 0.855, th: -0.34 },
    builder:  { u: 0.70, th: 0.72 },
    auditor:  { u: 0.645, th: -0.52 },
    scribe:   { u: 0.49, th: 0.42 },
  };
  /* ---- v5: 150s-periodic choreography so every loop is seamless ---- */
  const LOOP_W = Math.PI * 2 / DURATION;
  function whaleMotion(t) {
    // Slow, continuous oval glide (2 laps / 150s). At t=38.4 the whale is on the near arc, facing +X.
    const a = 2 * LOOP_W * (t - 38.4);
    const x = 0.05 + 0.29 * Math.sin(a), z = 0.10 + 0.17 * Math.cos(a) - 0.02;
    const y = 0.10 + 0.055 * Math.sin(2 * a + 0.5) + 0.022 * Math.sin(3 * LOOP_W * t + 1.1);
    // The whale keeps its cinematic 3/4 silhouette while gliding in a slow ellipse; heading/pitch/roll only sway gently.
    const yaw = -0.12 + 0.24 * Math.sin(a + 0.35) + 0.03 * Math.sin(2 * a + 1.2);
    const pitch = 0.030 * Math.sin(2 * a + 1.1) + 0.014 * Math.sin(5 * LOOP_W * t);
    const roll = 0.060 * Math.sin(a + 0.60) + 0.018 * Math.sin(3 * LOOP_W * t + 0.2);
    return { center: [x, y, z], yaw: yaw, pitch: pitch, roll: roll, a: a };
  }
  function agentWorldAt(id, t) {
    if (id === 'kun') { const m = whaleMotion(t); return [m.center[0], m.center[1] + 0.34, m.center[2]]; }
    const b = WORLD.agent[id]; if (!b) return [0, 0, 0];
    const k = (SUB_IDS.indexOf(id) + 1) * 0.73;
    return [b[0] + 0.075 * Math.sin(LOOP_W * t + k * 2.1), b[1] + 0.055 * Math.sin(2 * LOOP_W * t + k * 1.3), b[2] + 0.070 * Math.cos(LOOP_W * t + k * 0.9)];
  }

  const VIEW_BASE = {
    sonar:     { yaw: 0.48, pitch: 0.16, dist: 5.65, target: [0, 0.05, 0.00], pitchMin: -0.28, pitchMax: 1.15, distMin: 2.35, distMax: 9.5, tMin: [-2.8, -0.9, -2.4], tMax: [2.8, 2.0, 2.4] },
    chart:     { yaw: 0.00, pitch: 0.86, dist: 6.80, target: [0, 0.00, 0.05], pitchMin: 0.32, pitchMax: 1.34, distMin: 3.1, distMax: 11.0, tMin: [-3.9, -0.8, -2.6], tMax: [3.9, 1.4, 2.6] },
    formation: { yaw: 0.34, pitch: 0.14, dist: 8.15, target: [0, -0.05, 0.00], pitchMin: -0.28, pitchMax: 1.12, distMin: 2.3, distMax: 12.5, tMin: [-4.2, -1.6, -2.6], tMax: [4.2, 1.6, 2.6] },
  };
  const CAM_PRESETS = {
    sonar: [
      { id: 'std',   label: '标准', yaw: 0.48,  pitch: 0.16, dist: 5.65, target: [0, 0.05, 0.0] },
      { id: 'side',  label: '侧掠', yaw: -0.26, pitch: 0.08, dist: 4.95, target: [0.02, 0.08, 0.0] },
      { id: 'top',   label: '俯视', yaw: 0.36,  pitch: 1.04, dist: 5.85, target: [0, 0.02, 0.0] },
      { id: 'close', label: '特写', yaw: 0.28,  pitch: 0.10, dist: 3.15, target: [0.22, 0.12, 0.0] },
      { id: 'wake',  label: '尾迹', yaw: 2.42,  pitch: 0.17, dist: 4.65, target: [-0.22, 0.10, -0.05] },
    ],
    chart: [
      { id: 'std', label: '总览', yaw: 0.00, pitch: 0.86, dist: 6.80, target: [0, 0.0, 0.05] },
      { id: 'top', label: '俯视', yaw: 0.04, pitch: 1.26, dist: 7.10, target: [0, 0.0, 0.05] },
      { id: 'route', label: '航线', yaw: -0.36, pitch: 0.62, dist: 6.40, target: [0.1, 0.0, 0.1] },
    ],
    formation: [
      { id: 'std', label: '全队', yaw: 0.34, pitch: 0.14, dist: 8.15, target: [0, -0.05, 0.0] },
      { id: 'top', label: '俯瞰', yaw: 0.18, pitch: 0.92, dist: 8.60, target: [0, -0.1, 0.0] },
      { id: 'kun', label: '鲲', yaw: 0.30, pitch: 0.10, dist: 3.55, target: [0.08, 0.16, 0.0] },
    ],
  };

  const sim = { t: 0, playing: true, speed: 1, view: 'sonar', focus: null, sound: false, film: false, hoverAgent: null };

  window.EchoData = {
    DURATION,
    get MISSION() { return MISSION; },
    get SESSION_ID() { return SESSION_ID; },
    get MODEL_NAME() { return MODEL_NAME; },
    live: false, liveInfo, deliveryStart, deliveryActive,
    setMission(v) { MISSION = String(v == null ? '' : v); }, setSessionId(v) { SESSION_ID = String(v == null ? '' : v); }, setModelName(v) { MODEL_NAME = String(v == null ? '' : v); },
    AGENTS, AGENT_IDS, SUB_IDS, FAM, FAM_KEYS, TOOL_FAM,
    TASK_DEFS, TASK_SHORT, DELIVERABLES, EV, CALLS, CALL_BY_ID,
    CTX_KEYS, COMPACT_FROM, COMPACT_TO, COMPACT_DUR, BEATS, WORLD, VIEW_BASE, CAM_PRESETS,
    sim, pad2, clamp, lerp, easeOut, easeInOut, smooth, frac, hash, rnd, fmtInt, fmtK, fmtClock, fmtEventTime, rgba, mixRgb, hexToRgb, escapeHtml,
    pressureAt, compactionEnv, newState, resetStateTo, advanceTo, getState, currentPhase, energyOf, agentPhase,
    agentWorld, agentWorldAt, whaleMotion, taskWorld, taskBase, ANCHOR_SPEC,
  };
})();
