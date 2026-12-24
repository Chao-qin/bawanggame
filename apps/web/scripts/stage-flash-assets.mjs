import fs from 'node:fs'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '../../..')
const vendored = path.join(repoRoot, 'apps/web/vendor/ruffle')
const dependency = path.join(repoRoot, 'apps/web/node_modules/@ruffle-rs/ruffle')
// The deterministic frame-sync build lives in vendor/ruffle; the stock npm package is only a fallback for fresh
// checkouts before the vendored assets are present.
const ruffleRoot = fs.existsSync(path.join(vendored, 'ruffle.js')) ? vendored : dependency
const publicRoot = path.join(repoRoot, 'public')
const ruffleFiles = fs.existsSync(ruffleRoot) ? fs.readdirSync(ruffleRoot) : []
const wasmFiles = ruffleFiles.filter((name) => name.endsWith('.wasm'))

if (!ruffleFiles.includes('ruffle.js') || !ruffleFiles.includes('LICENSE_MIT') || !ruffleFiles.includes('LICENSE_APACHE') || wasmFiles.length !== 2) {
  throw new Error('Ruffle package assets are incomplete; expected loader, two WASM files, and both licenses')
}
if (ruffleRoot === vendored && !ruffleFiles.includes('SYNC_BUILD')) {
  throw new Error('Vendored Ruffle is missing its deterministic sync build marker')
}

const ruffleDest = path.join(publicRoot, 'ruffle')
const flashDest = path.join(publicRoot, 'flash')
fs.mkdirSync(ruffleDest, { recursive: true })
fs.mkdirSync(flashDest, { recursive: true })

// Drop stale hashed wasm from an earlier Ruffle build so only the staged loader's modules remain.
for (const name of fs.readdirSync(ruffleDest)) {
  if (/^ruffle_web[\w-]*\.[A-Z0-9]{8}\.wasm$/.test(name) && !wasmFiles.includes(name)) fs.rmSync(path.join(ruffleDest, name))
}
for (const name of ['ruffle.js', 'LICENSE_MIT', 'LICENSE_APACHE', ...wasmFiles]) {
  fs.copyFileSync(path.join(ruffleRoot, name), path.join(ruffleDest, name))
}

const games = [
  {
    source: 'games/flash/sample-game.swf',
    destination: 'sample-game.swf',
  },
  {
    source: 'games/flash/fruit-madness/FruitMadness.swf',
    destination: 'fruit-madness.swf',
  },
  {
    source: 'games/flash/gold-miner.swf',
    destination: 'gold-miner.swf',
  },
]

const gameLicense = path.join(repoRoot, 'games/flash/fruit-madness/LICENSE')
if (!fs.existsSync(gameLicense)) throw new Error('Missing MIT license for Fruit Madness: games/flash/fruit-madness/LICENSE')
const sampleGameLicense = path.join(repoRoot, 'games/flash/LICENSE')
if (!fs.existsSync(sampleGameLicense)) throw new Error('Missing MIT license for Star Catcher: games/flash/LICENSE')
const goldMinerNotice = path.join(repoRoot, 'games/flash/gold-miner/NOTICE.md')
if (!fs.existsSync(goldMinerNotice)) throw new Error('Missing source notice for Gold Miner: games/flash/gold-miner/NOTICE.md')

for (const game of games) {
  const source = path.join(repoRoot, game.source)
  if (!fs.existsSync(source)) throw new Error(`Missing bundled Flash game: ${game.source}`)
  fs.copyFileSync(source, path.join(flashDest, game.destination))
}

// Chinese device font for Ruffle (FlashPlayer.jsx fontSources).
const fontRoot = path.join(repoRoot, 'runtime/flash/fonts')
const fontDest = path.join(ruffleDest, 'fonts')
fs.mkdirSync(fontDest, { recursive: true })
for (const name of ['NotoSansSC-Regular-subset.otf', 'LICENSE']) {
  const source = path.join(fontRoot, name)
  if (!fs.existsSync(source)) throw new Error(`Missing Flash device font file: runtime/flash/fonts/${name}`)
  fs.copyFileSync(source, path.join(fontDest, name))
}

fs.copyFileSync(
  gameLicense,
  path.join(flashDest, 'fruit-madness-LICENSE'),
)
fs.copyFileSync(
  sampleGameLicense,
  path.join(flashDest, 'sample-game-LICENSE'),
)
fs.copyFileSync(
  goldMinerNotice,
  path.join(flashDest, 'gold-miner-NOTICE.md'),
)

// Use compact line metrics for fixed-height Flash device text fields.
// Keep the original outlines, advances and source font intact.
const font = fs.readFileSync(path.join(fontRoot, 'NotoSansSC-Regular-subset.otf'))
const tables = new Map()
for (let i = 12; i < 12 + 16 * font.readUInt16BE(4); i += 16) {
  tables.set(font.toString('ascii', i, i + 4), { entry: i, offset: font.readUInt32BE(i + 8), length: font.readUInt32BE(i + 12) })
}
function checksum(offset, length) {
  let sum = 0
  for (let i = offset; i < offset + length; i += 4) sum = (sum + font.readUInt32BE(i)) >>> 0
  return sum
}
const head = tables.get('head').offset
if (font.readUInt16BE(head + 18) !== 1000) throw new Error('Unexpected Flash font units per em')
font.writeUInt32BE(0, head + 8)
for (const [tag, start] of [['hhea', 4], ['OS/2', 68]]) {
  const { entry, offset, length } = tables.get(tag)
  font.writeInt16BE(800, offset + start)
  font.writeInt16BE(-200, offset + start + 2)
  font.writeUInt32BE(checksum(offset, length), entry + 4)
}
font.writeUInt32BE((0xb1b0afba - checksum(0, font.length)) >>> 0, head + 8)
fs.writeFileSync(path.join(fontDest, 'compact-sc.otf'), font)
