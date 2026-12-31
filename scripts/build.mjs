// dsh-abyssal-echo — bundles src/screen/* into the single-file assets/screen.html.
// Usage: node scripts/build.mjs   (Node >= 20, zero dependencies)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const SRC = path.join(ROOT, 'src', 'screen')
const V4 = path.join(SRC, 'v4')
const read = (f) => fs.readFileSync(f, 'utf8')

const template = read(path.join(V4, 'template.html'))
const css = read(path.join(V4, 'style.css')) + '\n' + read(path.join(SRC, 'live.css'))
const js = [
  read(path.join(V4, 'data.js')),
  read(path.join(V4, 'engine.js')),
  read(path.join(SRC, 'live.js')),
  read(path.join(V4, 'ui.js')),
].join('\n')

let out = template.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js)
if (out.includes('/*__CSS__*/') || out.includes('/*__JS__*/')) throw new Error('template placeholders were not replaced')
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true })
const target = path.join(ROOT, 'assets', 'screen.html')
fs.writeFileSync(target, out)
console.log('built assets/screen.html', (out.length / 1024).toFixed(1) + ' KB')
