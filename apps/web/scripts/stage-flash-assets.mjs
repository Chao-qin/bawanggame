import fs from 'node:fs'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '../../..')
const ruffleRoot = path.join(repoRoot, 'apps/web/node_modules/@ruffle-rs/ruffle')
const publicRoot = path.join(repoRoot, 'public')
const ruffleFiles = fs.existsSync(ruffleRoot) ? fs.readdirSync(ruffleRoot) : []
const wasmFiles = ruffleFiles.filter((name) => name.endsWith('.wasm'))

if (!ruffleFiles.includes('ruffle.js') || !ruffleFiles.includes('LICENSE_MIT') || !ruffleFiles.includes('LICENSE_APACHE') || wasmFiles.length !== 2) {
  throw new Error('Ruffle package assets are incomplete; expected loader, two WASM files, and both licenses')
}

const ruffleDest = path.join(publicRoot, 'ruffle')
const flashDest = path.join(publicRoot, 'flash')
fs.mkdirSync(ruffleDest, { recursive: true })
fs.mkdirSync(flashDest, { recursive: true })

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
