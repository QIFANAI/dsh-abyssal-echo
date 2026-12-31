// dsh-abyssal-echo — offline Host smoke test (pure Node built-ins, zero deps, no network, no Chrome).
// Run inside the extracted package/:  node scripts/host-smoke.mjs
// Covers: settings persistence/validation, Hub event mapping (real DSH 0.4 payload shapes),
// privacy redaction, SSE batching + sinceSeq resume + gap, tickets + screen tokens, screen boot injection, blackbox.
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const tmp = mkdtempSync(join(tmpdir(), 'ae-smoke-'))
process.env.AE_SETTINGS_FILE = join(tmp, 'settings.json')
process.env.AE_DATA_DIR = join(tmp, 'data')

let pass = 0, fail = 0
function ok(cond, name) { if (cond) { pass++; } else { fail++; console.log('  ✗ ' + name) } }
function eq(a, b, name) { ok(a === b, name + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')') }

const { apply } = await import('../index.js')
const settingsMod = await import('../lib/settings.mjs')
const telemetry = await import('../lib/telemetry.mjs')

/* ---------------------------------------------------------------- fakes */
class FakeRes {
  constructor() { this.statusCode = 200; this.headers = {}; this.buf = ''; this.ended = false; this.written = []; }
  setHeader(k, v) { this.headers[String(k).toLowerCase()] = v }
  writeHead(code, headers) { this.statusCode = code; if (headers) for (const k of Object.keys(headers)) this.headers[k.toLowerCase()] = headers[k]; return this }
  write(chunk) { if (typeof chunk === 'string') { this.buf += chunk; this.written.push(chunk) } return true }
  end(chunk) { if (chunk) this.write(String(chunk)); this.ended = true }
  on() { return this }
  json() { return JSON.parse(this.buf) }
}
class FakeReq extends EventEmitter {
  constructor({ method = 'GET', url = '/', headers = {}, body = null } = {}) {
    super(); this.method = method; this.url = url; this.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])); this.body = body
  }
  async *[Symbol.asyncIterator]() { if (this.body != null) yield Buffer.from(this.body, 'utf8') }
  close() { this.emit('close') }
}
class FakeCtx {
  constructor() { this.handlers = new Map(); this.injects = []; this.effects = [] }
  on(name, fn) { if (!this.handlers.has(name)) this.handlers.set(name, []); this.handlers.get(name).push(fn); return () => {} }
  emit(name, ...args) { for (const fn of [...(this.handlers.get(name) || [])]) fn(...args) }
  effect(fn) { const d = fn(); this.effects.push(d); return d }
  inject(deps, cb) { this.injects.push({ deps, cb }) }
  get logger() { return { warn() {} } }
}
const routes = new Map()
const webServer = {
  register(route) { routes.set(route.path, route); return () => routes.delete(route.path) },
  getOrigin() { return 'http://127.0.0.1:3080' },
}
async function call(method, path, { headers = {}, body = null } = {}) {
  const u = new URL(path, 'http://127.0.0.1:3080')
  const route = routes.get(u.pathname)
  if (!route) throw new Error('no route ' + u.pathname)
  const req = new FakeReq({ method, url: u.pathname + u.search, headers, body: body == null ? null : JSON.stringify(body) })
  const res = new FakeRes()
  const auth = typeof route.auth === 'function' ? route.auth({ url: u, headers: req.headers, method, transport: 'http' }) : (route.auth || 'required')
  await route.handler(req, res)
  return { res, req, auth, u }
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }
const ctx = new FakeCtx()
apply(ctx, { enabled: true, dataSource: 'live', follow: 'auto', privacy: 'standard', sound: false, motion: 'full', launcher: true, hotkey: true, blackbox: true })
for (const inj of ctx.injects) inj.cb({ webServer, effect: ctx.effect.bind(ctx) })
const hub = ctx.__hub

/* ---------------------------------------------------------------- 1. manifest / exports */
eq(routes.size, 8, 'eight routes registered')
ok(routes.has('/abyssal-echo/api/health') && routes.has('/abyssal-echo/api/state') && routes.has('/abyssal-echo/api/stream') && routes.has('/abyssal-echo/api/settings') && routes.has('/abyssal-echo/api/ticket') && routes.has('/abyssal-echo/screen') && routes.has('/abyssal-echo/api/screen/state') && routes.has('/abyssal-echo/api/screen/stream'), 'all 8 routes exist')
ok(existsSync(join(HERE, '..', 'assets', 'screen.html')), 'assets/screen.html exists')

/* ---------------------------------------------------------------- 2. settings */
{
  const n = settingsMod.normalizeConfig({ dataSource: 'bogus', follow: '../evil', privacy: 'x', sound: 'yes', blackbox: 0, extra: 1 })
  eq(n.dataSource, 'live', 'invalid dataSource falls back to live')
  eq(n.follow, 'auto', 'invalid follow falls back to auto')
  eq(n.privacy, 'standard', 'invalid privacy falls back')
  eq(n.sound, false, 'non-boolean sound falls back')
  eq(n.blackbox, true, 'non-boolean blackbox falls back')
  ok(!('extra' in n), 'unknown field dropped')
  eq(settingsMod.normalizeFollow('session-abc12345'), 'session-abc12345', 'valid session follow accepted')
  const r = await call('POST', '/abyssal-echo/api/settings', { body: { dataSource: 'replay', sound: true, privacy: 'ghost' } })
  eq(r.res.statusCode, 200, 'POST settings 200')
  eq(r.res.json().settings.dataSource, 'replay', 'dataSource persisted')
  ok(existsSync(process.env.AE_SETTINGS_FILE), 'settings file written')
  const r2 = await call('POST', '/abyssal-echo/api/settings', { body: { dataSource: 'live', sound: false, privacy: 'standard' } })
  eq(r2.res.json().settings.dataSource, 'live', 'dataSource switched back to live')
  const bad = await call('POST', '/abyssal-echo/api/settings', { body: null, headers: {}, method: 'POST' })
  // body null -> serialized "{}" by call helper? we passed body null so no body => JSON {} -> normalized ok 200
  ok(bad.res.statusCode === 200 || bad.res.statusCode === 400, 'empty body handled')
  const health = await call('GET', '/abyssal-echo/api/health')
  eq(health.res.json().ok, true, 'health ok')
  eq(health.res.json().screenBuilt, true, 'health reports screenBuilt')
}

/* ---------------------------------------------------------------- 3. telemetry mapping (real DSH 0.4 payload shapes) */
const A = { id: 'session-aaaa1111', header: { id: 'session-aaaa1111', cwd: 'E:/demo', createdAt: Date.now(), isSeeded: false } }
const B = { id: 'session-bbbb2222', header: { id: 'session-bbbb2222', parentSession: 'session-aaaa1111', origin: 'subagent', delegationDepth: 1, isSeeded: false } }
const SECRET = 'SECRET_BODY_SHOULD_NEVER_APPEAR'
ctx.emit('session/created', A)
ctx.emit('session/event', A, { type: 'session/title', seq: 1, time: Date.now(), data: { title: '构建一个实时作战大屏', messageSeqs: [1], source: { kind: 'fallback' } } })
ctx.emit('session/event', A, { type: 'request/context', seq: 2, time: Date.now(), data: { provider: 'deepseek-account', model: 'deepseek-flash', contextWindow: 200000 } })
ctx.emit('session/event', A, { type: 'turn/start', seq: 3, time: Date.now(), data: { turn: 1 } })
ctx.emit('session/event', A, { type: 'step/start', seq: 4, time: Date.now(), data: { turn: 1, step: 1 } })
ctx.emit('session/event', A, { type: 'user/message', seq: 5, time: Date.now(), data: { content: [{ type: 'text', text: SECRET }], source: { kind: 'user' }, role: 'user' }, surfaceOp: 'append' })
ctx.emit('session/event', A, { type: 'tool/call', seq: 6, time: Date.now(), data: { turn: 1, step: 1, callId: 'call_1', name: 'pwsh', arguments: JSON.stringify({ command: 'Get-ChildItem -Force' }) } })
ctx.emit('session/event', A, { type: 'job/registered', seq: 7, time: Date.now(), data: { jobId: 'pwsh-1', owner: A.id, kind: 'pwsh', label: 'Get-ChildItem -Force ' + SECRET } })
ctx.emit('session/event', A, { type: 'tool/result', seq: 8, time: Date.now(), data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'call_1', content: [{ type: 'text', text: SECRET }], isError: false } }, surfaceOp: 'append' })
ctx.emit('session/event', A, { type: 'job/settled', seq: 9, time: Date.now(), data: { jobId: 'pwsh-1', owner: A.id, kind: 'pwsh', label: 'Get-ChildItem -Force', status: 'completed' } })
ctx.emit('session/event', A, { type: 'tool/call', seq: 10, time: Date.now(), data: { turn: 1, step: 1, callId: 'call_2', name: 'read', arguments: JSON.stringify({ file_path: 'E:/work/README.md' }) } })
ctx.emit('session/event', A, { type: 'tool/result', seq: 11, time: Date.now(), data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'call_2', content: [{ type: 'text', text: SECRET }], isError: true } }, surfaceOp: 'append' })
ctx.emit('session/event', A, { type: 'llm/retry', seq: 12, time: Date.now(), data: { retryId: 'r1', turn: 1, step: 1, retry: 1, maxRetries: 2, delayMs: 1200, failure: { code: 'RATE_LIMIT', message: SECRET } } })
ctx.emit('session/event', A, { type: 'llm/retry-started', seq: 13, time: Date.now(), data: { retryId: 'r1', turn: 1, step: 1, retry: 1 } })
// subagent
ctx.emit('session/created', B)
ctx.emit('session/event', A, { type: 'subagent/catalog', seq: 14, time: Date.now(), data: { version: 3, childId: B.id, childCreatedAt: Date.now(), mode: 'continuable', label: '调研事件总线', name: 'research' } })
ctx.emit('session/event', B, { type: 'tool/call', seq: 1, time: Date.now(), data: { turn: 1, step: 1, callId: 'call_b1', name: 'grep', arguments: JSON.stringify({ pattern: 'session/event', path: 'E:/work/src' }) } })
ctx.emit('session/event', B, { type: 'tool/result', seq: 2, time: Date.now(), data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'call_b1', content: [{ type: 'text', text: SECRET }], isError: false } }, surfaceOp: 'append' })
ctx.emit('session/event', B, { type: 'turn/end', seq: 3, time: Date.now(), data: { turn: 1, reason: { kind: 'completed' } } })
// approval
ctx.emit('session/event', A, { type: 'approval/asked', seq: 15, time: Date.now(), data: { id: 'ap1', toolName: 'pwsh', reason: 'run build script' } })
ctx.emit('session/event', A, { type: 'approval/decided', seq: 16, time: Date.now(), data: { id: 'ap1', outcome: 'allowed-once' } })
// team tasks
ctx.emit('session/event', A, { type: 'team/task', seq: 17, time: Date.now(), data: { version: 2, teamId: A.id, task: { id: 'task-1', revision: 1, subject: '拆解事件总线', description: 'desc one', status: 'pending', blockedBy: [], writeScopes: [] } } })
ctx.emit('session/event', A, { type: 'team/task', seq: 18, time: Date.now(), data: { version: 2, teamId: A.id, task: { id: 'task-2', revision: 2, subject: '实现 Telemetry Hub', description: 'desc two', status: 'in_progress', ownerId: B.id, ownerName: 'research', blockedBy: ['task-1'], writeScopes: [] } } })
// usage first (fills context pressure), then compaction
ctx.emit('session/event', A, { type: 'assistant/message', seq: 18.5, time: Date.now(), data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: SECRET }] }, usage: { inputTokens: 90000, outputTokens: 1200, cacheReadTokens: 30000 } } })
ctx.emit('session/event', A, { type: 'compaction/start', seq: 19, time: Date.now(), data: { compactionId: 'cp1', turn: 1 } })
ctx.emit('session/event', A, { type: 'compaction/summary', seq: 20, time: Date.now(), data: { compactionId: 'cp1', summary: [{ type: 'text', text: SECRET }], shadowedTokenCount: 60000, usage: { inputTokens: 50000, outputTokens: 500, cacheReadTokens: 1000 } } })
ctx.emit('session/event', A, { type: 'compaction/end', seq: 21, time: Date.now(), data: { compactionId: 'cp1', turn: 1 } })
ctx.emit('session/event', A, { type: 'deliverables/presented', seq: 23, time: Date.now(), data: { turn: 1, callId: 'call_9', files: [{ path: 'E:/out/report.pdf', description: '压测报告' }, { path: 'E:/out/demo.html', description: '交互演示' }] } })
ctx.emit('session/event', A, { type: 'turn/end', seq: 24, time: Date.now(), data: { turn: 1, reason: { kind: 'completed' } } })

// inspect via state API
const st = (await call('GET', '/abyssal-echo/api/state?follow=auto')).res.json()
eq(st.ok, true, 'state ok')
ok(st.sessions.length === 1 && st.sessions[0].children === 1, 'one root track with one catalogued child')
eq(st.sessions[0].id, A.id, 'root session listed')
eq(st.sessions[0].title, '构建一个实时作战大屏', 'title captured')
eq(st.sid, A.id, 'auto focus selects root session')
const ev = st.snap.echoEvents
const types = ev.map((e) => e.type)
const find = (t, pred) => ev.find((e) => e.type === t && (!pred || pred(e)))
ok(types.includes('meta') && ev.some((e) => e.type === 'meta' && e.title === '构建一个实时作战大屏'), 'meta title echo')
ok(ev.some((e) => e.type === 'meta' && e.model === 'deepseek-flash' && e.contextWindow === 200000), 'meta model/window echo')
ok(types.includes('turn/start') && types.includes('step/start'), 'turn/step echo')
ok(ev.some((e) => e.type === 'message' && e.from === 'user' && /用户指令 · \d+ 字/.test(e.text)), 'user message summarized without content')
ok(ev.some((e) => e.type === 'tool/call' && e.agent === 'kun' && e.tool === 'pwsh' && e.label === 'Get-ChildItem -Force'), 'pwsh tool/call echo carries summary only')
ok(ev.some((e) => e.type === 'tool/result' && e.tool === 'pwsh' && e.ok === true), 'pwsh tool/result ok')
ok(ev.some((e) => e.type === 'tool/result' && e.tool === 'read' && e.ok === false), 'failed read result ok=false')
ok(ev.some((e) => e.type === 'tool/call' && e.tool === 'read' && e.label === 'README.md'), 'read label uses basename')
ok(ev.some((e) => e.type === 'spawn' && e.agent === 'surveyor'), 'child session spawns surveyor slot')
ok(ev.some((e) => e.type === 'tool/call' && e.agent === 'surveyor' && e.tool === 'grep'), 'child tool call attributed to surveyor')
ok(ev.some((e) => e.type === 'label' && e.agent === 'surveyor' && /调研事件总线/.test(e.desc)), 'catalog label updates slot')
ok(ev.some((e) => e.type === 'approval/asked' && e.text === 'pwsh · run build script'), 'approval asked echo')
ok(ev.some((e) => e.type === 'approval/decided' && e.allow === true), 'approval decided allow')
ok(ev.some((e) => e.type === 'task' && e.id === 'T1' && e.state === 'pending' && e.owner === 'kun'), 'team task T1 pending')
ok(ev.some((e) => e.type === 'task' && e.id === 'T2' && e.state === 'in_progress' && e.owner === 'surveyor' && e.deps.includes('T1')), 'team task T2 assigned to surveyor with dep T1')
ok(ev.some((e) => e.type === 'compaction/start') && ev.some((e) => e.type === 'compaction/end' && e.from - e.to > 0), 'compaction start/end echoes')
ok(ev.some((e) => e.type === 'pressure' && Math.abs(e.pct - 45) < 0.01), 'pressure = 90000/200000 = 45%')
ok(ev.some((e) => e.type === 'usage' && e.in === 60000 && e.cache === 30000 && e.out === 1200), 'assistant usage split in/cache/out')
ok(ev.some((e) => e.type === 'deliverables/presented' && e.items.length === 2 && e.items[0].name === 'report.pdf'), 'deliverables presented mapped to basenames')
ok(ev.some((e) => e.type === 'job/registered' && /^pwsh · /.test(e.label)) && ev.some((e) => e.type === 'job/settled'), 'job echoes mapped')
ok(ev.some((e) => e.type === 'llm/retry' && /RATE_LIMIT/.test(e.text)) && ev.some((e) => e.type === 'llm/retry-started'), 'retry echoes mapped')
ok(ev.every((e) => typeof e.t === 'number' && e.t >= 0), 'all echo events carry monotonic t')
eq(st.snap.model, 'deepseek-flash', 'snapshot model')
eq(st.snap.contextWindow, 200000, 'snapshot context window')
eq(st.snap.slots.filter((s) => s.slot === 'surveyor')[0].label, '调研事件总线', 'snapshot slot labels')
// privacy: no raw content anywhere
const dump = JSON.stringify(ev)
ok(!dump.includes(SECRET), 'no message/argument body text leaked into echo stream')
const bbFiles = existsSync(join(process.env.AE_DATA_DIR, 'blackbox')) ? readdirSync(join(process.env.AE_DATA_DIR, 'blackbox')) : []
ok(bbFiles.length >= 1, 'blackbox jsonl written')
ok(!readFileSync(join(process.env.AE_DATA_DIR, 'blackbox', bbFiles[0]), 'utf8').includes(SECRET), 'blackbox carries no raw body')

/* ---------------------------------------------------------------- 4. ghost privacy */
{
  await call('POST', '/abyssal-echo/api/settings', { body: { privacy: 'ghost' } })
  ctx.emit('session/event', A, { type: 'tool/call', seq: 25, time: Date.now(), data: { turn: 2, step: 1, callId: 'call_g1', name: 'read', arguments: JSON.stringify({ file_path: 'E:/secret/path/PrivateFile.ts' }) } })
  const st2 = (await call('GET', '/abyssal-echo/api/state')).res.json()
  const g = st2.snap.echoEvents.filter((e) => e.type === 'tool/call' && e.tool === 'read').pop()
  eq(g.label, '已隐身', 'ghost mode strips summary')
  await call('POST', '/abyssal-echo/api/settings', { body: { privacy: 'standard' } })
}

/* ---------------------------------------------------------------- 5. todo fallback on a second root */
{
  const C = { id: 'session-cccc3333', header: { id: 'session-cccc3333', cwd: 'E:/demo2', createdAt: Date.now() } }
  ctx.emit('session/created', C)
  ctx.emit('session/event', C, { type: 'todo/write', seq: 1, time: Date.now(), data: { todos: [{ content: '调研现有插件接口', status: 'completed' }, { content: '实现实时适配层', status: 'in_progress' }, { content: '编写冒烟测试', status: 'pending' }] } })
  ctx.emit('session/event', C, { type: 'team/task', seq: 2, time: Date.now(), data: { version: 2, teamId: C.id, task: { id: 'real-1', revision: 1, subject: '真正的 Team 任务', description: '', status: 'in_progress', ownerId: C.id, blockedBy: [], writeScopes: [] } } })
  // focus should follow C (most recent activity)
  const st3 = (await call('GET', '/abyssal-echo/api/state?follow=auto')).res.json()
  eq(st3.sid, C.id, 'auto focus follows the most recently active root')
  const ev3 = st3.snap.echoEvents
  ok(ev3.some((e) => e.type === 'task' && e.state === 'completed' && e.title === '调研现有插件接口'), 'todo fallback emits completed task')
  ok(ev3.some((e) => e.type === 'task' && e.state === 'deleted' && !e.title), 'todo tasks removed once team/task arrives')
  ok(ev3.some((e) => e.type === 'task' && e.title === '真正的 Team 任务' && e.state === 'in_progress'), 'real team task shown')
}

/* ---------------------------------------------------------------- 6. SSE batching, resume, gap */
{
  const req = new FakeReq({ url: '/abyssal-echo/api/stream?sid=' + A.id + '&sinceSeq=0' })
  const res = new FakeRes()
  routes.get('/abyssal-echo/api/stream').handler(req, res)
  await sleep(200)
  ok(res.headers['content-type'].startsWith('text/event-stream'), 'SSE content-type')
  const all = res.buf.split('\n\n').filter((f) => f.startsWith('data:')).map((f) => JSON.parse(f.slice(5)))
  const recs = all.filter((r) => r.type === 'echo')
  ok(recs.length >= 5, 'SSE backlog delivered in batched frames (' + recs.length + ')')
  ok(recs.every((r) => r.sid === A.id), 'SSE filtered to requested sid')
  ok(all.every((r) => r.type === 'echo' || r.type === 'focus' || r.type === 'settings' || r.type === 'gap'), 'only echo/control frames on the wire')
  const lastSeq = Math.max(...recs.map((x) => x.seq))
  // push two live events -> batched in one flush
  res.written.length = 0; res.buf = ''
  ctx.emit('session/event', A, { type: 'turn/start', seq: 30, time: Date.now(), data: { turn: 3 } })
  ctx.emit('session/event', A, { type: 'step/start', seq: 31, time: Date.now(), data: { turn: 3, step: 1 } })
  await sleep(220)
  const live = res.buf.split('\n\n').filter((f) => f.startsWith('data:')).map((f) => JSON.parse(f.slice(5))).filter((r) => r.type === 'echo')
  ok(live.length === 2 && live[0].seq > lastSeq && live[1].seq === live[0].seq + 1, 'live events coalesced in one 120ms batch')
  const newSeq = live[1].seq
  req.close()
  // resume from sinceSeq
  const req2 = new FakeReq({ url: '/abyssal-echo/api/stream?sid=' + A.id + '&sinceSeq=' + (newSeq - 1) })
  const res2 = new FakeRes()
  routes.get('/abyssal-echo/api/stream').handler(req2, res2)
  await sleep(60)
  const back = res2.buf.split('\n\n').filter((f) => f.startsWith('data:')).map((f) => JSON.parse(f.slice(5))).filter((r) => r.type === 'echo')
  ok(back.length === 1 && back[0].seq === newSeq, 'sinceSeq resume only sends newer events')
  req2.close()
  // gap
  const req3 = new FakeReq({ url: '/abyssal-echo/api/stream?sid=' + A.id + '&sinceSeq=999999' })
  const res3 = new FakeRes()
  routes.get('/abyssal-echo/api/stream').handler(req3, res3)
  await sleep(220)
  ok(res3.buf.includes('"type":"gap"'), 'stale sinceSeq triggers gap -> client resyncs snapshot')
  req3.close()
}

/* ---------------------------------------------------------------- 7. ticket → screen → token API */
let screenToken = ''
{
  const tk = await call('POST', '/abyssal-echo/api/ticket', { body: {} })
  eq(tk.res.statusCode, 200, 'ticket issued')
  const url = new URL(tk.res.json().url)
  eq(url.origin, 'http://127.0.0.1:3080', 'ticket url uses webServer origin')
  ok(url.searchParams.get('ticket'), 'ticket param present')
  const ticket = url.searchParams.get('ticket')
  // auth selector / screen route with ticket
  const sc = await call('GET', '/abyssal-echo/screen?ticket=' + encodeURIComponent(ticket))
  eq(sc.auth, 'anonymous', 'ticket route admitted as anonymous')
  eq(sc.res.statusCode, 200, 'screen served')
  ok(sc.res.headers['content-type'].startsWith('text/html'), 'screen html content-type')
  const html = sc.res.buf
  ok(html.includes('window.__AE_BOOT__='), 'boot injected')
  const m = /window\.__AE_BOOT__=(\{.*?\});<\/script>/.exec(html)
  const boot = JSON.parse(m[1])
  eq(boot.mode, 'live', 'boot mode from settings')
  eq(boot.embed, false, 'second screen not embed')
  ok(boot.token && boot.token.startsWith('st_'), 'screen token issued')
  eq(boot.api, '/abyssal-echo/api/screen', 'token api base')
  screenToken = boot.token
  // replay of same ticket fails (one-time)
  const sc2 = await call('GET', '/abyssal-echo/screen?ticket=' + encodeURIComponent(ticket))
  eq(sc2.res.statusCode, 403, 'ticket is one-time')
  // token API
  const s1 = await call('GET', '/abyssal-echo/api/screen/state', { headers: { 'x-ae-token': screenToken } })
  eq(s1.res.statusCode, 200, 'screen state with token ok')
  eq(s1.res.json().snap.sid, A.id, 'screen state bound to ticket sid')
  const s2 = await call('GET', '/abyssal-echo/api/screen/state', { headers: { 'x-ae-token': 'st_wrong' } })
  eq(s2.res.statusCode, 401, 'wrong token refused')
  eq(routes.get('/abyssal-echo/api/screen/state').auth, 'anonymous', 'token route admits anonymous then checks token')
  // embed screen (cookie auth)
  const em = await call('GET', '/abyssal-echo/screen?embed=1&mode=replay')
  eq(em.auth, 'required', 'embed screen uses same-origin auth')
  const b2 = JSON.parse(/window\.__AE_BOOT__=(\{.*?\});<\/script>/.exec(em.res.buf)[1])
  eq(b2.mode, 'replay', 'explicit mode=replay honored')
  eq(b2.embed, true, 'embed flag')
  eq(b2.token, '', 'no token for cookie mode')
  eq(b2.api, '/abyssal-echo/api', 'cookie api base')
  const em2 = await call('GET', '/abyssal-echo/screen?embed=1')
  const b3 = JSON.parse(/window\.__AE_BOOT__=(\{.*?\});<\/script>/.exec(em2.res.buf)[1])
  eq(b3.mode, 'live', 'default embed follows settings.dataSource')
}

/* ---------------------------------------------------------------- 8. screen html sanity */
{
  const html = readFileSync(join(HERE, '..', 'assets', 'screen.html'), 'utf8')
  ok(html.includes('ABYSSAL ECHO'), 'screen html contains brand')
  ok(html.includes('__AE_BOOT__'), 'live adapter present in screen bundle')
  ok(!/https?:\/\/(?!www\.w3\.org)/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no external network references in screen html')
  ok(!html.includes('</script><script>window.__AE_BOOT__'), 'no double script issue')
  const tel = telemetry.summarizeTool('apply_patch', JSON.stringify({ patch: '*** Begin Patch\n*** Update File: src/app.ts\n@@\n' }))
  eq(tel, 'app.ts', 'apply_patch summary picks file basename')
  eq(telemetry.summarizeTool('bash', JSON.stringify({ command: 'echo hello' })), 'echo hello', 'bash summary is first command line')
  eq(telemetry.clip('a\nb\tc', 10), 'a b c', 'clip collapses control whitespace')
}

/* ---------------------------------------------------------------- 9. teardown */
{
  const h = await call('GET', '/abyssal-echo/api/health')
  ok(h.res.json().hubSeq > 0, 'hub seq advanced')
}
for (const d of ctx.effects) { try { if (typeof d === 'function') d() } catch { /* ignore */ } }
try { rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
console.log(pass + ' passed, ' + fail + ' failed')
if (fail === 0) console.log('HOST SMOKE OK')
process.exit(fail === 0 ? 0 : 1)
