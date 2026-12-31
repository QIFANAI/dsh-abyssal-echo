// dsh-abyssal-echo - verify a packed installer tarball end to end.
// Extracts the .tgz with Node built-ins only (no bash/tar, works identically on
// Windows / macOS / Linux) and then runs the packaged host smoke test.
//
// Usage: node scripts/verify-package.mjs <pack.tgz | directory-containing-a-tgz>
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { spawnSync } from 'node:child_process'

const target = process.argv[2]
if (!target) {
  console.error('usage: node scripts/verify-package.mjs <pack.tgz | dir>')
  process.exit(2)
}

function findTgz(p) {
  const abs = path.resolve(p)
  if (!fs.existsSync(abs)) return null
  if (fs.statSync(abs).isFile()) return abs
  const hits = fs.readdirSync(abs).filter((f) => f.endsWith('.tgz')).map((f) => path.join(abs, f))
  if (hits.length === 1) return hits[0]
  if (hits.length > 1) throw new Error('more than one .tgz in ' + abs + ': ' + hits.join(', '))
  return null
}

const tgz = findTgz(target)
if (!tgz) {
  console.error('no tarball found: ' + target)
  process.exit(2)
}

const tar = zlib.gunzipSync(fs.readFileSync(tgz))
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-verify-'))

let off = 0
let files = 0
let dirs = 0
while (off + 512 <= tar.length) {
  const header = tar.subarray(off, off + 512)
  if (header.every((b) => b === 0)) break
  let name = header.subarray(0, 100).toString('utf8').replace(/\0[\s\S]*$/, '')
  const prefix = header.subarray(345, 500).toString('utf8').replace(/\0[\s\S]*$/, '')
  if (prefix) name = prefix + '/' + name
  const size = parseInt(header.subarray(124, 136).toString('ascii').replace(/[^0-7]/g, ''), 8) || 0
  const type = String.fromCharCode(header[156])
  off += 512
  const data = tar.subarray(off, off + size)
  off += Math.ceil(size / 512) * 512
  if (type === '5' || name.endsWith('/')) {
    // directory entry (typeflag '5', or a name ending in '/')
    dirs++
    fs.mkdirSync(path.join(outDir, ...name.replace(/\/$/, '').split('/')), { recursive: true })
    continue
  }
  if (type !== '0' && type !== '\0') continue
  const dest = path.join(outDir, ...name.split('/'))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, data)
  files++
}

console.log('extracted ' + files + ' files + ' + dirs + ' dirs from ' + path.basename(tgz))
console.log('  -> ' + outDir)

const smoke = path.join(outDir, 'package', 'scripts', 'host-smoke.mjs')
if (!fs.existsSync(smoke)) {
  console.error('FAIL: packaged scripts/host-smoke.mjs is missing')
  process.exit(1)
}
for (const must of ['index.js', 'lib/telemetry.mjs', 'lib/settings.mjs', 'lib/screen.mjs', 'lib/client.js', 'assets/screen.html', 'cordis.patch.yml', 'package.json', 'icon.svg']) {
  if (!fs.existsSync(path.join(outDir, 'package', ...must.split('/')))) {
    console.error('FAIL: packaged file missing: ' + must)
    process.exit(1)
  }
}
console.log('package layout OK')

const res = spawnSync(process.execPath, [smoke], { stdio: 'inherit' })
if (res.status !== 0) {
  console.error('FAIL: packaged host smoke exited with ' + res.status)
  process.exit(res.status || 1)
}
console.log('PACKAGE VERIFY OK')