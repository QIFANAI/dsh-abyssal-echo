// dsh-abyssal-echo — Telemetry Hub (Host half, read-only).
// Subscribes to DSH session lifecycle events, folds real DSH 0.4 session events into the
// replay-shaped echo stream the screen state machine understands, keeps a bounded ring buffer,
// and streams 120ms batches over SSE with sinceSeq resume. Content blocks are never stored:
// only tool name + <=32 char summaries (or type names in ghost mode).
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const SUB_IDS = ['surveyor', 'architect', 'builder', 'auditor', 'scribe']
export const TASK_IDS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']

const FAMILY = {
  read: 'READ', read_image: 'READ', grep: 'READ', glob: 'READ', find: 'READ', search: 'READ', skill: 'READ',
  bash: 'EXEC', pwsh: 'EXEC', shell: 'EXEC', terminal: 'EXEC',
  write: 'WRITE', edit: 'WRITE', apply_patch: 'WRITE', patch: 'WRITE', str_replace_editor: 'WRITE',
  web_search: 'WEB', web_fetch: 'WEB',
  send_message: 'TEAM', team_task: 'TEAM', todo_write: 'TEAM', wait_agent: 'TEAM', ask_user_question: 'TEAM',
  subagent_spawn: 'AGENT', subagent_fork: 'AGENT', subagent_send: 'AGENT', subagent_wait: 'AGENT',
  deliver: 'OUT', deliverables: 'OUT', present_files: 'OUT',
}

export function toolFamily(name) {
  const n = String(name || '').toLowerCase()
  if (FAMILY[n]) return FAMILY[n]
  if (n.startsWith('subagent')) return 'AGENT'
  if (n.startsWith('web_')) return 'WEB'
  if (n.startsWith('team') || n.includes('message') || n.includes('todo') || n.startsWith('ask_user')) return 'TEAM'
  if (n.startsWith('deliver') || n.includes('present')) return 'OUT'
  if (n.includes('read') || n.includes('grep') || n.includes('glob') || n.startsWith('skill')) return 'READ'
  if (n.includes('write') || n.includes('edit') || n.includes('patch')) return 'WRITE'
  return 'EXEC'
}

/** Collapse whitespace / control chars and cut to n code points (adds an ellipsis when cut). */
export function clip(value, n = 32) {
  const s = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  const chars = Array.from(s)
  if (chars.length <= n) return chars.join('')
  return chars.slice(0, n).join('') + '…'
}

export function baseName(p) {
  const s = String(p == null ? '' : p).trim().replace(/^["']|["']$/g, '').replace(/[\\/]+$/, '')
  if (!s) return ''
  const parts = s.split(/[\\/]/)
  return parts[parts.length - 1] || s
}

function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  let out = ''
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') out += (out ? ' ' : '') + block.text
  }
  return out
}

function hash32(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0).toString(36)
}

/** <=28 char argument summary (no tool prefix; the renderer already prints the tool name). Never returns raw argument bodies. */
export function summarizeTool(tool, argsRaw) {
  const name = clip(String(tool || 'tool'), 24)
  let a = argsRaw
  if (typeof a === 'string') {
    if (a.length > 80000) a = null
    else { try { a = JSON.parse(a) } catch { a = { raw: a } } }
  }
  if (!a || typeof a !== 'object' || Array.isArray(a)) return ''
  const lower = name.toLowerCase()
  const get = (keys) => { for (const k of keys) { const v = a[k]; if (v !== undefined && v !== null && v !== '') return v } return null }
  let summary = ''
  // apply_patch style bodies: pull the first file header out of the patch text
  if (lower.includes('patch')) {
    const body = [a.patch, a.input, a.diff].find((x) => typeof x === 'string')
    if (body) {
      const m = /\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*([^\n\r]+)/.exec(body) || /(?:---|\+\+\+)\s+[ab]\/([^\n\r\t]+)/.exec(body)
      if (m) summary = baseName(m[1])
    }
  }
  if (!summary && ['read', 'edit', 'write', 'image'].some((x) => lower.includes(x))) {
    const v = get(['file_path', 'filePath', 'path', 'target_file', 'file', 'files', 'directory', 'dir'])
    if (v) summary = baseName(Array.isArray(v) ? (typeof v[0] === 'string' ? v[0] : '') : String(v))
  }
  if (!summary) {
    const v = get(['command', 'cmd', 'script', 'code'])
    if (typeof v === 'string') summary = v.split(/\r?\n/)[0].replace(/^\s*[$>#]\s*/, '')
  }
  if (!summary) {
    const v = get(['query', 'pattern', 'url', 'uri', 'name', 'label', 'subject', 'title', 'description', 'prompt', 'to', 'recipient', 'agent', 'taskId', 'task_id', 'skill', 'method', 'id', 'message', 'text'])
    if (v != null) summary = typeof v === 'string' ? v : (typeof v === 'object' ? JSON.stringify(v) : String(v))
  }
  if (!summary) {
    for (const k of Object.keys(a)) { if (typeof a[k] === 'string' && a[k].trim()) { summary = a[k]; break } }
  }
  return clip(summary, 28)
}

export class TelemetryHub {
  constructor(options = {}) {
    this.now = options.now || Date.now
    this.getConfig = options.getConfig || (() => ({}))
    this.blackboxDir = options.blackboxDir || ''
    this.dshVersion = options.dshVersion || ''
    this.log = options.log || (() => {})
    this.ringCap = 4096
    this.echoCap = 4000
    this.flushMs = 120
    this._reset()
  }

  _reset() {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null }
    for (const sub of this.subs || []) { try { sub.res.end() } catch { /* ignore */ } }
    this.tracks = new Map()
    this.sessionRoot = new Map()
    this.seq = 0
    this.ring = []
    this.buffer = []
    this.ctrl = []
    this.subs = new Set()
    this.flushTimer = null
    this.focusId = null
    this.startedAt = this.now()
  }

  reset() { this._reset() }

  /* ------------------------------------------------------------ wiring */
  attach(ctx) {
    const guard = (fn) => (...args) => { try { return fn(...args) } catch (e) { this.log('hub: ' + (e && e.message ? e.message : e)) } }
    ctx.on('session/created', guard((session) => this.onSessionCreated(session)))
    ctx.on('session/event', guard((session, event) => this.onSessionEvent(session, event)))
    ctx.on('session/disposed', guard((session) => this.onSessionDisposed(session)))
    try {
      const list = ctx.sessions && typeof ctx.sessions.list === 'function' ? ctx.sessions.list() : []
      for (const s of list) this.onSessionCreated(s, true)
    } catch { /* no session store yet; session/created will catch up */ }
  }

  /* ------------------------------------------------------------ tracks */
  _t(track) { return Math.max(0, (this.now() - track.liveSince) / 1000) }

  _newTrack(session) {
    const h = session.header || {}
    const now = this.now()
    return {
      rootId: session.id || h.id, createdAt: now, liveSince: now, lastActivity: now, tLast: 0,
      echo: [], slots: new Map(), slotMeta: {}, catalog: new Map(), children: new Set(),
      taskSlots: new Map(), taskSlotAt: {}, todoSlots: new Map(), todoSig: {}, taskRev: {},
      hasTeam: false, pending: new Map(), callSeq: 0, approvals: new Map(), compactions: new Map(), jobs: new Map(),
      title: h.title ? clip(String(h.title), 80) : '', model: '', provider: '', contextWindow: 128000,
      pressure: 0, lastInput: 0, tokens: { in: 0, cache: 0, out: 0 }, turns: 0, disposed: false,
      cwd: h.cwd || '', sessionCreatedAt: Number(h.createdAt) || now,
    }
  }

  onSessionCreated(session, quiet = false) {
    if (!session) return
    const id = session.id || (session.header && session.header.id)
    if (!id || this.sessionRoot.has(id)) return
    const h = session.header || {}
    const parent = h.parentSession
    if (parent && h.origin === 'subagent') {
      const rootId = this.sessionRoot.get(parent) || (this.tracks.has(parent) ? parent : null)
      const track = rootId ? this.tracks.get(rootId) : null
      if (track) {
        this.sessionRoot.set(id, rootId)
        track.children.add(id)
        track.lastActivity = this.now()
        const label = track.catalog.get(id) || ''
        const sp = this._ensureSlot(track, id, label)
        if (sp.fresh) this._emitSpawn(track, sp.slot, label)
        this._noteActivity(track)
        return
      }
    }
    // top-level (or orphan subagent / side / rewind) → own track
    this.sessionRoot.set(id, id)
    const track = this._newTrack(session)
    this.tracks.set(id, track)
    if (session.header && session.header.origin === 'subagent') {
      // orphan child shown as its own root: label the root whale accordingly
      track.title = track.title || '子代理会话'
    }
    if (!quiet) this._noteActivity(track)
    else this._ensureFocus()
  }

  onSessionDisposed(session) {
    const id = session && session.id
    if (!id) return
    const rootId = this.sessionRoot.get(id)
    const track = rootId ? this.tracks.get(rootId) : null
    if (!track) return
    if (rootId === id) { track.disposed = true; track.lastActivity = this.now(); this._ensureFocus() }
    else {
      const slot = track.slots.get(id)
      if (slot && track.slotMeta[slot]) track.slotMeta[slot].disposed = true
    }
  }

  onSessionEvent(session, ev) {
    if (!session || !ev || !ev.type) return
    const id = session.id
    if (!id) return
    let rootId = this.sessionRoot.get(id)
    if (!rootId) { this.onSessionCreated(session, true); rootId = this.sessionRoot.get(id) }
    if (!rootId) return
    const track = this.tracks.get(rootId)
    if (!track) return
    const now = this.now()
    track.lastActivity = now
    let slot = 'kun'
    if (rootId !== id) {
      slot = track.slots.get(id)
      if (!slot) {
        const label = track.catalog.get(id) || ''
        const sp = this._ensureSlot(track, id, label)
        slot = sp.slot
        if (sp.fresh) this._emitSpawn(track, slot, label)
      }
      if (track.slotMeta[slot]) track.slotMeta[slot].lastT = this._t(track)
    }
    this._mapEvent(track, id, slot, ev, now)
    this._noteActivity(track)
  }

  /* ------------------------------------------------------------ slots */
  _ensureSlot(track, childSid, label) {
    const clean = clip(label || '', 28)
    if (track.slots.has(childSid)) {
      const s = track.slots.get(childSid)
      if (track.slotMeta[s] && clean) track.slotMeta[s].label = clean
      return { slot: s, fresh: false, label: clean }
    }
    const used = new Set(track.slots.values())
    let pick = SUB_IDS.find((s) => !used.has(s))
    if (!pick) {
      pick = SUB_IDS.slice().sort((a, b) => ((track.slotMeta[a] && track.slotMeta[a].lastT) || 0) - ((track.slotMeta[b] && track.slotMeta[b].lastT) || 0))[0]
      for (const [k, v] of track.slots) { if (v === pick) { track.slots.delete(k); break } }
    }
    track.slots.set(childSid, pick)
    track.slotMeta[pick] = { sid: childSid, label: clean, lastT: this._t(track), disposed: false }
    return { slot: pick, fresh: true, label: clean }
  }

  _emitSpawn(track, slot, label) {
    const clean = clip(label || '', 28)
    this._push(track, { type: 'spawn', agent: slot, label: clean })
  }

  _emitLabel(track, slot, label) {
    const clean = clip(label || '', 28)
    if (!clean) return
    if (track.slotMeta[slot]) track.slotMeta[slot].label = clean
    this._push(track, { type: 'label', agent: slot, desc: '子代理 · ' + clean })
  }

  /* ------------------------------------------------------------ emit */
  _redact(e, cfg) {
    if (!cfg || cfg.privacy !== 'ghost') return e
    switch (e.type) {
      case 'tool/call': case 'tool/result': e.label = '已隐身'; break
      case 'message': e.text = e.from === 'user' ? '用户指令' : '协作传讯'; break
      case 'approval/asked': case 'approval/decided': e.text = String(e.text || '').split(' · ')[0]; break
      case 'job/registered': case 'job/settled': e.label = '后台任务'; break
      case 'llm/retry': e.text = '模型重试'; break
      case 'task': if (e.desc) e.desc = ''; break
      case 'label': e.desc = '子代理'; break
      default: break
    }
    return e
  }

  _push(track, e) {
    const raw = this._t(track)
    e.t = Math.round(Math.max(raw, track.tLast + 0.002) * 1000) / 1000
    track.tLast = e.t
    const cfg = this.getConfig() || {}
    this._redact(e, cfg)
    track.echo.push(e)
    if (track.echo.length > this.echoCap) track.echo.splice(0, track.echo.length - this.echoCap)
    this.seq += 1
    const rec = { seq: this.seq, sid: track.rootId, e }
    this.ring.push(rec)
    if (this.ring.length > this.ringCap) this.ring.splice(0, this.ring.length - this.ringCap)
    this.buffer.push(rec)
    if (this.buffer.length > 2000) this.buffer.splice(0, this.buffer.length - 2000)
    this._blackbox(track, rec)
    this._scheduleFlush()
    return e
  }

  _blackbox(track, rec) {
    const cfg = this.getConfig() || {}
    if (!cfg.blackbox || !this.blackboxDir) return
    try {
      mkdirSync(this.blackboxDir, { recursive: true })
      const file = join(this.blackboxDir, String(track.rootId).replace(/[^A-Za-z0-9._-]/g, '_') + '.jsonl')
      try {
        if (existsSync(file) && statSync(file).size > 8 * 1024 * 1024) {
          const old = file + '.1'
          try { rmSync(old, { force: true }) } catch { /* ignore */ }
          renameSync(file, old)
        }
      } catch { /* ignore rotation errors */ }
      appendFileSync(file, JSON.stringify({ ts: this.now(), seq: rec.seq, sid: track.rootId, t: rec.e.t, type: rec.e.type, e: rec.e }) + '\n', 'utf8')
    } catch { /* blackbox is best-effort */ }
  }

  /* ------------------------------------------------------------ focus */
  _ensureFocus() {
    let best = null
    for (const tr of this.tracks.values()) {
      if (tr.disposed) continue
      if (!best || tr.lastActivity > best.lastActivity) best = tr
    }
    if (!best) for (const tr of this.tracks.values()) { if (!best || tr.lastActivity > best.lastActivity) best = tr }
    const id = best ? best.rootId : null
    if (id !== this.focusId) {
      this.focusId = id
      this.ctrl.push({ type: 'focus', sid: id })
      this._scheduleFlush()
    }
  }

  _noteActivity(track) {
    track.lastActivity = this.now()
    let best = null
    for (const tr of this.tracks.values()) {
      if (tr.disposed) continue
      if (!best || tr.lastActivity > best.lastActivity) best = tr
    }
    if (!best) best = track
    if (best.rootId !== this.focusId) {
      this.focusId = best.rootId
      this.ctrl.push({ type: 'focus', sid: this.focusId })
      this._scheduleFlush()
    }
  }

  /* ------------------------------------------------------------ event mapping */
  _mapEvent(track, originSid, slot, ev, now) {
    const d = ev.data || {}
    const T = () => this._t(track)
    switch (ev.type) {
      case 'session/title': {
        const title = clip(d.title || '', 80)
        if (!title || title === track.title) break
        track.title = title
        this._push(track, { type: 'meta', title, sid: track.rootId })
        break
      }
      case 'request/context': {
        const e = { type: 'meta' }
        let changed = false
        if (d.model && String(d.model) !== track.model) { track.model = clip(String(d.model), 40); e.model = track.model; changed = true }
        if (typeof d.contextWindow === 'number' && d.contextWindow > 0 && d.contextWindow !== track.contextWindow) {
          track.contextWindow = d.contextWindow; e.contextWindow = d.contextWindow; changed = true
        }
        if (changed) this._push(track, e)
        break
      }
      case 'model/selection': {
        if (!track.model && d.model) { track.model = clip(String(d.model), 40); this._push(track, { type: 'meta', model: track.model }) }
        break
      }
      case 'turn/start': {
        track.turns = Number(d.turn) || track.turns + 1
        this._push(track, { type: 'turn/start', turn: track.turns, agent: slot })
        break
      }
      case 'step/start': {
        this._push(track, { type: 'step/start', turn: Number(d.turn) || 0, step: Number(d.step) || 0, agent: slot })
        break
      }
      case 'turn/end': {
        const reason = (d.reason && d.reason.kind) || 'completed'
        for (const [cid, p] of [...track.pending]) {
          if (p.slot !== slot || p.originSid !== originSid) continue
          track.pending.delete(cid)
          this._push(track, { type: 'tool/result', agent: p.slot, tool: p.tool, id: p.echoId, label: p.label, ok: true, dur: Math.max(0.05, Math.round((T() - p.t0) * 100) / 100) })
        }
        this._push(track, { type: 'turn/end', reason, agent: slot })
        break
      }
      case 'tool/call': {
        if (!d.callId || !d.name) break
        const tool = clip(String(d.name), 24)
        const label = summarizeTool(tool, d.arguments)
        const echoId = 'c' + (++track.callSeq)
        track.pending.set(d.callId, { echoId, slot, originSid, tool, label, t0: T() })
        this._push(track, { type: 'tool/call', agent: slot, tool, id: echoId, label })
        break
      }
      case 'tool/result': {
        const msg = d.message || {}
        const cid = msg.toolCallId || d.toolCallId
        let p = cid ? track.pending.get(cid) : null
        if (p) track.pending.delete(cid)
        else {
          let lastKey = null
          for (const [k, v] of track.pending) { if (v.slot === slot) lastKey = k }
          if (lastKey) { p = track.pending.get(lastKey); track.pending.delete(lastKey) }
        }
        const ok = !(msg.isError === true)
        if (p) {
          this._push(track, { type: 'tool/result', agent: p.slot, tool: p.tool, id: p.echoId, label: p.label, ok, dur: Math.max(0.05, Math.round((T() - p.t0) * 100) / 100) })
        } else {
          const tool = 'tool'
          const eid = 'c' + (++track.callSeq)
          this._push(track, { type: 'tool/call', agent: slot, tool, id: eid, label: 'tool' })
          this._push(track, { type: 'tool/result', agent: slot, tool, id: eid, label: 'tool', ok, dur: 0.2 })
        }
        break
      }
      case 'assistant/message': {
        const u = d.usage || {}
        const inTok = Math.max(0, Number(u.inputTokens) || 0)
        const outTok = Math.max(0, Number(u.outputTokens) || 0)
        const cacheRead = Math.min(inTok, Math.max(0, Number(u.cacheReadTokens) || 0))
        if (inTok || outTok) {
          track.tokens.in += Math.max(0, inTok - cacheRead); track.tokens.cache += cacheRead; track.tokens.out += outTok
          this._push(track, { type: 'usage', agent: slot, in: Math.max(0, inTok - cacheRead), cache: cacheRead, out: outTok })
        }
        if (inTok > 0 && track.contextWindow > 0) {
          const pct = Math.min(100, (inTok / track.contextWindow) * 100)
          if (track.pressure === 0 || Math.abs(pct - track.pressure) >= 0.05) {
            track.pressure = pct
            this._push(track, { type: 'pressure', pct: Math.round(pct * 10) / 10 })
          }
          track.lastInput = inTok
        }
        break
      }
      case 'approval/asked': {
        const toolName = clip(String(d.toolName || 'tool'), 24)
        const reason = d.reason ? clip(String(d.reason), 22) : ''
        const text = reason ? toolName + ' · ' + reason : toolName
        track.approvals.set(String(d.id || ('ap-' + this.seq)), { slot, text })
        this._push(track, { type: 'approval/asked', agent: slot, text })
        break
      }
      case 'approval/decided': {
        const key = String(d.id || '')
        const prev = track.approvals.get(key) || { slot, text: 'approval' }
        track.approvals.delete(key)
        this._push(track, { type: 'approval/decided', agent: prev.slot || slot, allow: d.outcome === 'allowed-once', text: prev.text })
        break
      }
      case 'compaction/start': {
        const key = String(d.compactionId || ('cp-' + this.seq))
        const from = Math.round(track.pressure)
        track.compactions.set(key, { from, t0: T(), shadowed: 0 })
        this._push(track, { type: 'compaction/start', from, to: from, dur: 3.2 })
        break
      }
      case 'compaction/summary': {
        const c = track.compactions.get(String(d.compactionId || ''))
        if (c && typeof d.shadowedTokenCount === 'number') c.shadowed = d.shadowedTokenCount
        const su = d.usage
        if (su && (su.inputTokens || su.outputTokens)) {
          const inTok = Math.max(0, Number(su.inputTokens) || 0)
          const cacheRead = Math.min(inTok, Math.max(0, Number(su.cacheReadTokens) || 0))
          this._push(track, { type: 'usage', agent: 'kun', in: Math.max(0, inTok - cacheRead), cache: cacheRead, out: Math.max(0, Number(su.outputTokens) || 0) })
        }
        break
      }
      case 'compaction/end': {
        const key = String(d.compactionId || '')
        const c = track.compactions.get(key) || { from: Math.round(track.pressure), t0: T(), shadowed: 0 }
        track.compactions.delete(key)
        let to = c.shadowed > 0 ? Math.max(0, Math.round(c.from - (c.shadowed / Math.max(1, track.contextWindow)) * 100)) : Math.round(c.from * 0.55)
        if (to >= c.from) to = Math.max(0, c.from - 1)
        const dur = Math.max(0.6, Math.min(8, T() - c.t0))
        track.pressure = to
        this._push(track, { type: 'compaction/end', from: c.from, to, dur, summary: '压缩历史 → 摘要 · 释放 ' + Math.max(0, c.from - to) + '% 上下文压力' })
        this._push(track, { type: 'pressure', pct: to })
        break
      }
      case 'deliverables/presented': {
        const files = Array.isArray(d.files) ? d.files : []
        if (!files.length) break
        const items = files.slice(0, 4).map((f) => {
          const nm = baseName(f.path || f.name || 'file')
          return { name: clip(nm, 30), meta: clip(f.description || '交付物', 20) + ' · 文件', short: clip(nm, 10) }
        })
        this._push(track, { type: 'deliverables/presented', items })
        break
      }
      case 'job/registered': {
        const jid = String(d.jobId || ('job-' + this.seq))
        track.jobs.set(jid, 1)
        while (track.jobs.size > 24) { const first = track.jobs.keys().next().value; track.jobs.delete(first) }
        this._push(track, { type: 'job/registered', id: clip(jid, 24), label: clip(String(d.kind || 'job'), 10) + ' · ' + clip(String(d.label || d.kind || 'job'), 22) })
        break
      }
      case 'job/settled': {
        const jid = String(d.jobId || '')
        if (!track.jobs.has(jid)) break
        track.jobs.delete(jid)
        this._push(track, { type: 'job/settled', id: clip(jid, 24), label: clip(String(d.kind || 'job'), 10) + ' · ' + clip(String(d.label || ''), 22), status: d.status || 'completed' })
        break
      }
      case 'llm/retry': {
        const code = (d.failure && d.failure.code) || 'RETRY'
        const ms = Math.round(Number(d.delayMs) || 0)
        this._push(track, { type: 'llm/retry', agent: slot, text: code + ' · ' + ms + 'ms 退避 · 第 ' + (Number(d.retry) || 1) + ' 次' })
        break
      }
      case 'llm/retry-started': {
        this._push(track, { type: 'llm/retry-started', agent: slot })
        break
      }
      case 'user/message': {
        if (originSid !== track.rootId) break
        const src = d.source || {}
        if (src.kind && src.kind !== 'user') break
        const len = Array.from(contentText(d.content)).length
        this._push(track, { type: 'message', from: 'user', to: 'kun', text: '用户指令 · ' + len + ' 字' })
        break
      }
      case 'agent/inbox/spliced': {
        const ins = Array.isArray(d.inserted) ? d.inserted : []
        let sent = 0
        for (const m of ins) {
          if (sent >= 2) break
          const src = (m && m.source) || {}
          if (src.kind !== 'agent-message') continue
          const fromSid = src.senderSessionId || ''
          const from = fromSid === track.rootId ? 'kun' : (track.slots.get(fromSid) || 'kun')
          const to = slot
          const text = clip(contentText(m.content), 22) || (src.form === 'relay' ? '收到转达消息' : '协作传讯')
          this._push(track, { type: 'message', from, to, text })
          sent++
        }
        break
      }
      case 'team/message/queued': {
        const m = d.message || {}
        const from = m.senderId === track.rootId ? 'kun' : (track.slots.get(m.senderId) || 'kun')
        const to = m.targetId === track.rootId ? 'kun' : (track.slots.get(m.targetId) || 'kun')
        if (from === to) break
        this._push(track, { type: 'message', from, to, text: clip(contentText(m.content), 22) || '协作传讯' })
        break
      }
      case 'team/task': {
        this._onTeamTask(track, d.task)
        break
      }
      case 'todo/write': {
        if (!track.hasTeam) this._onTodo(track, d.todos)
        break
      }
      case 'subagent/catalog': {
        const cid = d.childId
        if (!cid) break
        const label = clip(String(d.label || d.name || ''), 28)
        if (label) track.catalog.set(cid, label)
        const slot = track.slots.get(cid)
        if (slot && label && track.slotMeta[slot] && track.slotMeta[slot].label !== label) this._emitLabel(track, slot, label)
        break
      }
      default:
        break
    }
  }

  /* ------------------------------------------------------------ task board */
  _onTeamTask(track, task) {
    if (!task || !task.id) return
    track.hasTeam = true
    if (track.todoSlots.size) {
      for (const [, slotId] of track.todoSlots) this._push(track, { type: 'task', id: slotId, title: '', owner: 'kun', deps: [], state: 'deleted', rev: 0 })
      track.todoSlots.clear(); track.todoSig = {}
    }
    const rid = String(task.id)
    let slot = track.taskSlots.get(rid)
    const t = this._t(track)
    if (!slot) {
      const used = new Set(track.taskSlots.values())
      for (const id of TASK_IDS) { if (!used.has(id)) { slot = id; break } }
      if (!slot) {
        const cands = TASK_IDS.slice().sort((a, b) => (track.taskSlotAt[a] || 0) - (track.taskSlotAt[b] || 0))
        slot = cands[0]
        for (const [k, v] of track.taskSlots) { if (v === slot) { track.taskSlots.delete(k); break } }
        this._push(track, { type: 'task', id: slot, title: '', owner: 'kun', deps: [], state: 'deleted', rev: 0 })
      }
      track.taskSlots.set(rid, slot)
    }
    track.taskSlotAt[slot] = t
    const rev = Number(task.revision) || 0
    if (task.status === 'deleted') {
      this._push(track, { type: 'task', id: slot, title: '', owner: 'kun', deps: [], state: 'deleted', rev })
      track.taskSlots.delete(rid)
      return
    }
    let owner = 'kun'
    if (task.ownerId) {
      if (task.ownerId === track.rootId) owner = 'kun'
      else if (track.slots.has(task.ownerId)) owner = track.slots.get(task.ownerId)
      else {
        const sp = this._ensureSlot(track, task.ownerId, task.ownerName || '')
        owner = sp.slot
        if (sp.fresh) this._emitSpawn(track, sp.slot, task.ownerName || '')
      }
    }
    const deps = []
    for (const dep of (Array.isArray(task.blockedBy) ? task.blockedBy : [])) {
      const dp = track.taskSlots.get(String(dep))
      if (dp && dp !== slot && deps.indexOf(dp) < 0) deps.push(dp)
    }
    const subject = String(task.subject || task.description || '任务')
    const title = clip(subject, 46)
    const state = task.status === 'completed' ? 'completed' : task.status === 'in_progress' ? 'in_progress' : 'pending'
    this._push(track, { type: 'task', id: slot, title, short: clip(subject, 8), desc: clip(String(task.description || ''), 90), owner, deps, state, rev })
  }

  _onTodo(track, todos) {
    if (!Array.isArray(todos) || !todos.length) return
    const seen = new Set()
    const t = this._t(track)
    for (const td of todos) {
      if (!td) continue
      const title = clip(String(td.content || ''), 46)
      if (!title) continue
      const key = 'todo:' + hash32(title)
      const state = td.status === 'completed' ? 'completed' : td.status === 'in_progress' ? 'in_progress' : td.status === 'cancelled' ? 'deleted' : 'pending'
      if (state === 'deleted') continue
      seen.add(key)
      let slot = track.todoSlots.get(key)
      if (!slot) {
        const used = new Set(track.todoSlots.values())
        for (const id of TASK_IDS) { if (!used.has(id)) { slot = id; break } }
        if (!slot) {
          const oldest = [...track.todoSlots.entries()].sort((a, b) => (track.taskSlotAt[a[1]] || 0) - (track.taskSlotAt[b[1]] || 0))[0]
          if (oldest) { slot = oldest[1]; track.todoSlots.delete(oldest[0]); delete track.todoSig[oldest[0]]; this._push(track, { type: 'task', id: slot, title: '', owner: 'kun', deps: [], state: 'deleted', rev: 0 }) }
        }
        if (!slot) continue
        track.todoSlots.set(key, slot)
      }
      track.taskSlotAt[slot] = t
      const sig = state + '|' + title
      if (track.todoSig[key] === sig) continue
      track.todoSig[key] = sig
      track.taskRev[slot] = (track.taskRev[slot] || 0) + 1
      this._push(track, { type: 'task', id: slot, title, short: clip(title, 8), desc: 'todo · ' + (td.status || 'pending'), owner: 'kun', deps: [], state, rev: track.taskRev[slot] })
    }
    for (const [key, slot] of [...track.todoSlots]) {
      if (seen.has(key)) continue
      this._push(track, { type: 'task', id: slot, title: '', owner: 'kun', deps: [], state: 'deleted', rev: 0 })
      track.todoSlots.delete(key); delete track.todoSig[key]
    }
  }

  /* ------------------------------------------------------------ read side */
  listSessions() {
    const out = []
    for (const tr of this.tracks.values()) {
      out.push({
        id: tr.rootId,
        title: tr.title || ('会话 ' + String(tr.rootId).replace(/^session-/, '').slice(0, 8)),
        live: !tr.disposed, events: tr.echo.length, updatedAt: tr.lastActivity,
        model: tr.model || '', children: tr.slots.size,
      })
    }
    out.sort((a, b) => b.updatedAt - a.updatedAt)
    return out
  }

  resolveSid(requested, follow) {
    if (requested && this.tracks.has(requested)) return requested
    if (follow && follow !== 'auto' && this.tracks.has(follow)) return follow
    if (this.focusId && this.tracks.has(this.focusId)) return this.focusId
    const first = this.listSessions()[0]
    return first ? first.id : null
  }

  snapshot(sid) {
    const tr = sid ? this.tracks.get(sid) : null
    if (!tr) return null
    return {
      sid: tr.rootId, seq: this.seq, nowT: Math.round(Math.max(tr.tLast, this._t(tr)) * 1000) / 1000,
      liveSince: tr.liveSince, title: tr.title, model: tr.model, contextWindow: tr.contextWindow,
      echoEvents: tr.echo.slice(), slots: Object.entries(tr.slotMeta).map(([slot, m]) => ({ slot, sid: m.sid, label: m.label })),
    }
  }

  statePayload(requestedSid, follow) {
    const sid = this.resolveSid(requestedSid, follow)
    return { ok: true, seq: this.seq, sessions: this.listSessions(), sid: sid || '', focus: this.focusId || '', snap: sid ? this.snapshot(sid) : null }
  }

  /* ------------------------------------------------------------ SSE */
  _scheduleFlush() {
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this._flush() }, this.flushMs)
    if (this.flushTimer.unref) this.flushTimer.unref()
  }

  _write(sub, obj) { sub.res.write('data: ' + JSON.stringify(obj) + '\n\n') }

  _flush() {
    const ctrl = this.ctrl; this.ctrl = []
    const buf = this.buffer; this.buffer = []
    const lastSeq = buf.length ? buf[buf.length - 1].seq : 0
    for (const sub of [...this.subs]) {
      try {
        if (sub.needGap) { sub.needGap = false; this._write(sub, { type: 'gap' }) }
        for (const c of ctrl) this._write(sub, c)
        for (const rec of buf) {
          if (rec.seq <= sub.cursor) continue
          if (sub.sid && rec.sid !== sub.sid) continue
          this._write(sub, { type: 'echo', seq: rec.seq, sid: rec.sid, e: rec.e })
        }
        if (lastSeq > sub.cursor) sub.cursor = lastSeq
      } catch { this._drop(sub) }
    }
  }

  _drop(sub) {
    this.subs.delete(sub)
    try { sub.res.end() } catch { /* ignore */ }
  }

  subscribe(req, res, options = {}) {
    const sid = options.sid || ''
    const sinceSeq = Number.isFinite(Number(options.sinceSeq)) ? Number(options.sinceSeq) : 0
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    })
    res.write('retry: 2000\n\n')
    res.write(': abyssal-echo hub seq=' + this.seq + '\n\n')
    const sub = { res, sid, cursor: this.seq, needGap: false }
    if (sinceSeq > 0) {
      const firstSeq = this.ring.length ? this.ring[0].seq : this.seq + 1
      if (sinceSeq < firstSeq - 1 || sinceSeq > this.seq) sub.needGap = true
      else {
        for (const rec of this.ring) {
          if (rec.seq <= sinceSeq) continue
          if (sid && rec.sid !== sid) continue
          this._write(sub, { type: 'echo', seq: rec.seq, sid: rec.sid, e: rec.e })
        }
      }
    } else if (sid) {
      // first connection for a concrete session: replay the retained ring from the start
      for (const rec of this.ring) {
        if (rec.sid !== sid) continue
        this._write(sub, { type: 'echo', seq: rec.seq, sid: rec.sid, e: rec.e })
      }
    }
    this.subs.add(sub)
    if (sub.needGap) this._scheduleFlush()
    const hb = setInterval(() => { try { res.write(': hb ' + this.now() + '\n\n') } catch { /* ignore */ } }, 15000)
    if (hb.unref) hb.unref()
    const close = () => { clearInterval(hb); this.subs.delete(sub) }
    req.on('close', close)
    res.on('error', close)
    res.on('close', close)
  }

  closeAll() {
    for (const sub of [...this.subs]) this._drop(sub)
  }
}
