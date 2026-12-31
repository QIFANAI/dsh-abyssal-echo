// dsh-abyssal-echo — builds the npm-style local installer tarball (.tgz with top-level package/).
// Pure Node built-ins (zlib + deterministic ustar writer). Usage: node scripts/pack.mjs [outDir]
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.dirname(ROOT)
const outFile = path.join(outDir, pkg.name + '-' + pkg.version + '.tgz')

/* files that ship in the bundle (mirrors package.json "files") */
const INCLUDE = [
  'package.json', 'index.js', 'cordis.patch.yml', 'icon.svg', 'README.md', 'INSTALL.md', 'INSTALL_FOR_DSH.md', 'CHANGELOG.md', 'LICENSE',
  'lib', 'assets/screen.html', 'locale', 'docs', 'scripts/host-smoke.mjs',
  'src/screen',
]
/* repo-only directories that never ship inside the installer tarball.
   NOTE: docs/screenshots/ DOES ship, so the packaged README renders its images offline. */
const SKIP = [/^\.github\//, /^tools\//, /^releases\//]
function collect(rel, out) {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) throw new Error('missing file for package: ' + rel)
  const st = fs.statSync(abs)
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(abs).sort()) {
      if (name.startsWith('.')) continue
      collect(rel + '/' + name, out)
    }
  } else if (st.isFile()) {
    if (SKIP.some((re) => re.test(rel))) return
    out.push({ rel, abs, size: st.size, data: fs.readFileSync(abs) })
  }
}
const entries = []
for (const rel of INCLUDE) collect(rel, entries)
entries.sort((a, b) => a.rel < b.rel ? -1 : 1)

/* deterministic ustar */
function octal(n, len) { return n.toString(8).padStart(len - 1, '0') + '\0' }
function tarHeader(name, size, mode, mtime, typeflag) {
  const h = Buffer.alloc(512, 0)
  let n = name
  let prefix = ''
  if (Buffer.byteLength(n) > 100) {
    const idx = n.lastIndexOf('/', 150)
    prefix = n.slice(0, idx); n = n.slice(idx + 1)
  }
  h.write(n, 0, 100, 'utf8')
  h.write(octal(mode, 8), 100, 8, 'ascii')
  h.write(octal(0, 8), 108, 8, 'ascii')
  h.write(octal(0, 8), 116, 8, 'ascii')
  h.write(octal(size, 12), 124, 12, 'ascii')
  h.write(octal(mtime, 12), 136, 12, 'ascii')
  h.write('        ', 148, 8, 'ascii')
  h.write(typeflag || '0', 156, 1, 'ascii')
  h.write('ustar\0', 257, 6, 'ascii')
  h.write('00', 263, 2, 'ascii')
  h.write('root', 265, 32, 'ascii')
  h.write('root', 297, 32, 'ascii')
  h.write(prefix, 345, 155, 'utf8')
  let sum = 0
  for (let i = 0; i < 512; i++) sum += h[i]
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii')
  return h
}
const MTIME = Math.floor(new Date(pkg.version ? Date.UTC(2026, 11, 31) : Date.now()).getTime() / 1000)
const chunks = []
// directory entries (package/, package/lib/, ...)
const dirs = new Set(['package'])
for (const e of entries) {
  const parts = ('package/' + e.rel).split('/')
  for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
}
for (const d of [...dirs].sort()) chunks.push(tarHeader(d + '/', 0, 0o755, MTIME, '5'))
for (const e of entries) {
  const name = 'package/' + e.rel
  const mode = /\.(sh|cmd)$/.test(e.rel) ? 0o755 : 0o644
  chunks.push(tarHeader(name, e.size, mode, MTIME))
  chunks.push(e.data)
  const pad = (512 - (e.size % 512)) % 512
  if (pad) chunks.push(Buffer.alloc(pad, 0))
}
chunks.push(Buffer.alloc(1024, 0))
const tar = Buffer.concat(chunks)
const gz = zlib.gzipSync(tar, { level: 9 })
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(outFile, gz)
const sha = crypto.createHash('sha256').update(gz).digest('hex')
const manifest = entries.map((e) => e.rel + '  ' + e.size).join('\n') + '\n'
fs.writeFileSync(path.join(outDir, 'FILE-MANIFEST.txt'), manifest, 'utf8')
fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), sha + '  ' + path.basename(outFile) + '\n', 'utf8')
console.log('packed ' + outFile)
console.log('files ' + entries.length + ' · tgz ' + (gz.length / 1024).toFixed(1) + ' KB · raw ' + (tar.length / 1024).toFixed(1) + ' KB')
console.log('sha256 ' + sha)
