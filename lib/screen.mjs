// dsh-abyssal-echo — serves the single-file screen document with a per-request boot payload.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

let cache = { file: '', mtime: 0, size: 0, html: '' }

export function loadScreenHtml(assetsDir) {
  const file = join(assetsDir, 'screen.html')
  if (!existsSync(file)) return ''
  const st = statSync(file)
  if (cache.file !== file || cache.mtime !== st.mtimeMs || cache.size !== st.size) {
    cache = { file, mtime: st.mtimeMs, size: st.size, html: readFileSync(file, 'utf8') }
  }
  return cache.html
}

export function injectBoot(html, boot) {
  const json = JSON.stringify(boot)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  const tag = '<script>window.__AE_BOOT__=' + json + ';</script>'
  const i = html.indexOf('</head>')
  return i >= 0 ? html.slice(0, i) + tag + '\n' + html.slice(i) : tag + html
}

export function buildBoot(options) {
  const o = options || {}
  const boot = {
    mode: o.mode === 'live' ? 'live' : 'replay',
    sid: o.sid || '',
    follow: o.follow || 'auto',
    embed: !!o.embed,
    token: o.token || '',
    api: o.token ? '/abyssal-echo/api/screen' : '/abyssal-echo/api',
    sound: !!o.sound,
    motion: o.motion === 'reduce' ? 'reduce' : 'full',
    version: o.version || '',
    v: 7,
  }
  return boot
}
