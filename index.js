// dsh-abyssal-echo — Host half (DSH bundle plugin entry).
// Read-only telemetry: subscribes to DSH session events, serves the Telemetry Hub over HTTP/SSE
// and the single-file command-deck screen. Never writes to sessions, never stores message bodies.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TelemetryHub } from './lib/telemetry.mjs'
import { DEFAULTS, dataDir, normalizeConfig, normalizeFollow, readStoredSettings, settingsFile, writeStoredSettings } from './lib/settings.mjs'
import { buildBoot, injectBoot, loadScreenHtml } from './lib/screen.mjs'

const PKG_DIR = dirname(fileURLToPath(import.meta.url))
let PKG = { name: 'dsh-abyssal-echo', version: '0.0.0' }
try { PKG = JSON.parse(readFileSync(join(PKG_DIR, 'package.json'), 'utf8')) } catch { /* fallback identity */ }

/** DSH runtime version this build was verified against. */
export const TESTED_DSH = '0.4.0-rc.2'
export const name = 'dsh-abyssal-echo'
export { DEFAULTS, normalizeConfig, normalizeFollow }

function readDshVersion() {
  try {
    const root = process.env.DSH_INSTALL_DIR
    if (root) {
      const v = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
      if (v) return String(v)
    }
  } catch { /* keep probing */ }
  try {
    const home = join(homedir(), '.dsh', 'dsh-runtimes')
    for (const dir of readdirSync(home)) {
      const file = join(home, dir, 'runtime.json')
      if (!existsSync(file)) continue
      const v = JSON.parse(readFileSync(file, 'utf8')).desktopVersion
      if (v) return String(v)
    }
  } catch { /* keep probing */ }
  return 'dev'
}
const DSH_VERSION = readDshVersion()

const BASE = '/abyssal-echo'
const TICKET_TTL_MS = 5 * 60 * 1000
const SCREEN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000
const AUTH_ANONYMOUS = 'anonymous'

function sendJson(res, code, obj) {
  res.statusCode = code
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(JSON.stringify(obj))
}

function sendHtml(res, code, html) {
  res.statusCode = code
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('referrer-policy', 'no-referrer')
  res.end(html)
}

async function readJsonBody(req, limit = 64 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) return null
    chunks.push(chunk)
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch { return null }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8')
  const y = Buffer.from(String(b || ''), 'utf8')
  if (x.length !== y.length) return false
  return timingSafeEqual(x, y)
}

export function apply(ctx, rawConfig) {
  const patchConfig = normalizeConfig(rawConfig)
  const current = () => normalizeConfig(Object.assign({}, patchConfig, readStoredSettings()))

  const hub = new TelemetryHub({
    getConfig: current,
    blackboxDir: join(dataDir(), 'blackbox'),
    dshVersion: DSH_VERSION,
    log: (message) => { try { if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn('[abyssal-echo] ' + message) } catch { /* ignore */ } },
  })
  hub.attach(ctx)
  ctx.effect(() => () => { hub.closeAll(); hub.reset() }, 'dsh-abyssal-echo: telemetry hub')

  /** One-time second-screen tickets → bound read-only screen tokens. */
  const tickets = new Map()
  const screenTokens = new Map()
  function sweep() {
    const now = Date.now()
    for (const [k, v] of tickets) if (v.exp <= now) tickets.delete(k)
    for (const [k, v] of screenTokens) if (v.exp <= now) screenTokens.delete(k)
  }
  function screenTokenInfo(req) {
    const raw = req.headers['x-ae-token']
    const token = Array.isArray(raw) ? raw[0] : raw
    if (!token) return null
    sweep()
    for (const [k, v] of screenTokens) {
      if (safeEqual(k, token)) return { token: k, ...v }
    }
    return null
  }

  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.webServer
    const route = (path, handler, auth, label) =>
      webCtx.effect(() => server.register({ kind: 'exact', path, handler, auth }), 'dsh-abyssal-echo: ' + label)

    const publicInfo = () => ({ name: PKG.name, version: PKG.version, testedDsh: TESTED_DSH, dshVersion: DSH_VERSION, versionMatched: DSH_VERSION === TESTED_DSH })

    /* ---------------- health ---------------- */
    route(BASE + '/api/health', async (req, res) => {
      sendJson(res, 200, {
        ok: true, plugin: { name: PKG.name, version: PKG.version }, ...publicInfo(),
        hubSeq: hub.seq, subscribers: hub.subs.size, sessions: hub.listSessions(), uptimeSec: Math.round((Date.now() - hub.startedAt) / 1000),
        settings: current(), settingsFile: settingsFile(), dataDir: dataDir(), screenBuilt: !!loadScreenHtml(join(PKG_DIR, 'assets')),
      })
    }, undefined, '/api/health')

    /* ---------------- state snapshot ---------------- */
    route(BASE + '/api/state', async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      const cfg = current()
      const payload = hub.statePayload(url.searchParams.get('sid') || '', cfg.follow)
      sendJson(res, 200, Object.assign({ ok: true, version: PKG.version, dshVersion: DSH_VERSION, settings: cfg }, payload))
    }, undefined, '/api/state')

    /* ---------------- SSE stream ---------------- */
    route(BASE + '/api/stream', async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      hub.subscribe(req, res, { sid: url.searchParams.get('sid') || '', sinceSeq: url.searchParams.get('sinceSeq') || 0 })
    }, undefined, '/api/stream')

    /* ---------------- settings ---------------- */
    route(BASE + '/api/settings', async (req, res) => {
      if (req.method === 'POST') {
        const body = await readJsonBody(req)
        if (!body) { sendJson(res, 400, { ok: false, error: 'invalid-json' }); return }
        const before = current()
        const topPatch = Object.assign({}, body)
        delete topPatch.skin
        const next = normalizeConfig(Object.assign({}, before, topPatch))
        const ok = writeStoredSettings(next)
        if (ok) {
          hub.ctrl.push({ type: 'settings', settings: next })
          hub._scheduleFlush()
        }
        sendJson(res, ok ? 200 : 500, { ok, settings: next })
        return
      }
      sendJson(res, 200, { ok: true, settings: current(), patch: patchConfig, stored: readStoredSettings() })
    }, undefined, '/api/settings')

    /* ---------------- second-screen ticket ---------------- */
    route(BASE + '/api/ticket', async (req, res) => {
      if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method-not-allowed' }); return }
      const body = (await readJsonBody(req)) || {}
      const cfg = current()
      sweep()
      const sid = hub.resolveSid(typeof body.sid === 'string' ? body.sid : '', cfg.follow)
      if (!sid) { sendJson(res, 409, { ok: false, error: 'no-live-session', message: '当前没有可接入的实时会话；请先在设置里切到回放演示，或先在 DSH 里发起一个会话。' }); return }
      const ticket = randomBytes(18).toString('base64url')
      const exp = Date.now() + TICKET_TTL_MS
      tickets.set(ticket, { sid, exp })
      let origin = ''
      try { origin = server.getOrigin() } catch { /* fall through */ }
      if (!origin) {
        const host = req.headers.host || '127.0.0.1'
        origin = 'http://' + host
      }
      const url = origin.replace(/\/+$/, '') + BASE + '/screen?ticket=' + encodeURIComponent(ticket)
      sendJson(res, 200, { ok: true, url, expiresAt: exp, sid, ttlSec: Math.round(TICKET_TTL_MS / 1000) })
    }, undefined, '/api/ticket')

    /* ---------------- screen document ---------------- */
    route(BASE + '/screen', async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      const cfg = current()
      const html = loadScreenHtml(join(PKG_DIR, 'assets'))
      if (!html) { sendHtml(res, 503, '<!doctype html><meta charset="utf-8"><title>ABYSSAL ECHO</title><body style="background:#04101c;color:#9beaff;font:14px monospace;padding:40px">ABYSSAL ECHO screen bundle missing. Run <code>node scripts/build.mjs</code> inside the plugin package.</body>'); return }
      const ticket = url.searchParams.get('ticket') || ''
      const st = url.searchParams.get('st') || ''
      if (ticket || st) {
        sweep()
        let info = null
        if (ticket) {
          info = tickets.get(ticket) || null
          if (info) { tickets.delete(ticket); const token = 'st_' + randomBytes(24).toString('base64url'); screenTokens.set(token, { sid: info.sid, exp: Date.now() + SCREEN_TOKEN_TTL_MS }); info = { token, sid: info.sid } }
        } else {
          for (const [k, v] of screenTokens) { if (safeEqual(k, st)) { info = { token: k, sid: v.sid }; break } }
        }
        if (!info) { sendHtml(res, 403, '<!doctype html><meta charset="utf-8"><body style="background:#04101c;color:#ff9fb4;font:14px monospace;padding:40px">ABYSSAL ECHO · 第二屏票据无效或已过期，请在 DSH 大屏里重新生成。</body>'); return }
        const mode = url.searchParams.get('mode') === 'replay' ? 'replay' : cfg.dataSource
        const boot = buildBoot({ mode, sid: info.sid, follow: 'auto', embed: false, token: info.token, sound: cfg.sound, motion: cfg.motion, version: PKG.version })
        sendHtml(res, 200, injectBoot(html, boot))
        return
      }
      const wantMode = url.searchParams.get('mode')
      const mode = wantMode === 'live' || wantMode === 'replay' ? wantMode : cfg.dataSource
      const sid = url.searchParams.get('sid') || (cfg.follow !== 'auto' ? cfg.follow : '')
      const boot = buildBoot({ mode, sid, follow: cfg.follow, embed: url.searchParams.get('embed') === '1', token: '', sound: cfg.sound, motion: cfg.motion, version: PKG.version })
      sendHtml(res, 200, injectBoot(html, boot))
    }, (request) => {
      try {
        const u = request && request.url
        if (u && ((u.searchParams && (u.searchParams.has('ticket') || u.searchParams.has('st'))))) return AUTH_ANONYMOUS
        if (u && typeof u === 'string' && /[?&](ticket|st)=/.test(u)) return AUTH_ANONYMOUS
      } catch { /* fall through to required */ }
      return 'required'
    }, '/screen')

    /* ---------------- token-authenticated read-only API for the second screen ---------------- */
    route(BASE + '/api/screen/state', async (req, res) => {
      const info = screenTokenInfo(req)
      if (!info) { sendJson(res, 401, { ok: false, error: 'invalid-screen-token' }); return }
      const cfg = current()
      const payload = hub.statePayload(info.sid, 'auto')
      sendJson(res, 200, Object.assign({ ok: true, version: PKG.version, dshVersion: DSH_VERSION, settings: { sound: cfg.sound, motion: cfg.motion, dataSource: cfg.dataSource, privacy: cfg.privacy } }, payload))
    }, AUTH_ANONYMOUS, '/api/screen/state')

    route(BASE + '/api/screen/stream', async (req, res) => {
      const info = screenTokenInfo(req)
      if (!info) { sendJson(res, 401, { ok: false, error: 'invalid-screen-token' }); return }
      const url = new URL(req.url, 'http://127.0.0.1')
      hub.subscribe(req, res, { sid: info.sid, sinceSeq: url.searchParams.get('sinceSeq') || 0 })
    }, AUTH_ANONYMOUS, '/api/screen/stream')
  })
}
