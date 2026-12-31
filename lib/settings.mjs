// dsh-abyssal-echo — settings: defaults, validation, atomic persistence.
// Patch config (cordis.patch.yml) is the base layer; ~/.dsh/abyssal-echo.json overrides it.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const DEFAULTS = Object.freeze({
  enabled: true,
  // 核心开关：是否接入 DSH 会话的实时事件数据。'live' = 接入实时会话；'replay' = 只放 150 秒离线回放演示
  dataSource: 'live',
  // 实时模式下跟随哪个会话：'auto' 自动跟随最近活跃的根会话；或某个具体的 session id
  follow: 'auto',
  // standard = 只显示工具名 + ≤32 字摘要（不含对话正文）；ghost = 隐身模式，所有摘要替换为类型名
  privacy: 'standard',
  // 大屏环境音效默认开关（浏览器仍需要一次点击/按键才能起音）
  sound: false,
  // full = 完整动效；reduce = 减少动态（停用 CSS 动画与过渡）
  motion: 'full',
  // DSH 界面右下角悬浮入口按钮
  launcher: true,
  // Ctrl/Cmd + Shift + B 打开 / 关闭大屏
  hotkey: true,
  // 黑匣子：把只读事件元数据（已脱敏摘要）环形写入 ~/.dsh/abyssal-echo/blackbox/<session>.jsonl（8MB 轮转）
  blackbox: true,
})

const DATA_SOURCES = new Set(['live', 'replay'])
const PRIVACY = new Set(['standard', 'ghost'])
const MOTIONS = new Set(['full', 'reduce'])
const SESSION_RE = /^(session-)?[A-Za-z0-9_-]{4,90}$/

function bool(value, fallback) { return typeof value === 'boolean' ? value : fallback }

export function normalizeFollow(value) {
  const v = typeof value === 'string' ? value.trim() : ''
  return SESSION_RE.test(v) ? v : 'auto'
}

/** Accept only known fields; unknown values fall back to defaults. */
export function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const ds = typeof input.dataSource === 'string' ? input.dataSource.trim() : ''
  return {
    enabled: bool(input.enabled, DEFAULTS.enabled),
    dataSource: DATA_SOURCES.has(ds) ? ds : DEFAULTS.dataSource,
    follow: normalizeFollow(input.follow),
    privacy: PRIVACY.has(input.privacy) ? input.privacy : DEFAULTS.privacy,
    sound: bool(input.sound, DEFAULTS.sound),
    motion: MOTIONS.has(input.motion) ? input.motion : DEFAULTS.motion,
    launcher: bool(input.launcher, DEFAULTS.launcher),
    hotkey: bool(input.hotkey, DEFAULTS.hotkey),
    blackbox: bool(input.blackbox, DEFAULTS.blackbox),
  }
}

export function settingsFile() {
  return process.env.AE_SETTINGS_FILE || join(homedir(), '.dsh', 'abyssal-echo.json')
}

export function dataDir() {
  if (process.env.AE_DATA_DIR) return process.env.AE_DATA_DIR
  return join(homedir(), '.dsh', 'abyssal-echo')
}

export function readStoredSettings() {
  try {
    const raw = JSON.parse(readFileSync(settingsFile(), 'utf8'))
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

export function writeStoredSettings(value) {
  const file = settingsFile()
  const tmp = file + '.' + process.pid + '.tmp'
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
    renameSync(tmp, file)
    return true
  } catch {
    try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
    return false
  }
}
