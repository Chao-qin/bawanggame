import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const webRoot = path.join(mobileRoot, 'web')

const requiredFiles = [
  'index.html',
  'mobile-resource-version',
  'sw.js',
  'assets',
  'style/main.css',
  'keypad-canvas.js',
  'touchpad.js',
  'runtime/j2me/input-mapping.js',
  'runtime/j2me/touch-layout.js',
  'runtime/j2me/compat-i18n.js',
  'runtime/j2me/compat-vendor.js',
  'runtime/j2me/saves.js',
  'config/settings.js',
  'libs/PicoAudio.min.js',
  'libs/picoaudio-synth.js',
  'bld/main-all.js',
  'bld/long.wasm',
  'bld/pixels.wasm',
  'mrp-runtime.js',
  'runtime/mrp/vmrp/vmrp.js',
  'runtime/mrp/vmrp/vmrp.wasm',
  'runtime/mrp/vmrp/LICENSE',
  'maopao/hall/manifest.json',
  'jar-manifest.json',
  'jar',
  'ruffle/ruffle.js',
  'ruffle/ruffle_web_bg.QDRSAAAZ.wasm',
  'ruffle/ruffle_web-wasm_mvp_bg.UMWKJ7EM.wasm',
  'ruffle/LICENSE_MIT',
  'ruffle/LICENSE_APACHE',
  'ruffle/fonts/NotoSansSC-Regular-subset.otf',
  'ruffle/fonts/LICENSE',
  'flash/fruit-madness.swf',
  'flash/fruit-madness-LICENSE',
  'flash/gold-miner.swf',
  'flash/gold-miner-NOTICE.md',
  'flash/sample-game.swf',
  'flash/sample-game-LICENSE',
  'flash-icons/fruit-madness.svg',
  'flash-icons/gold-miner.svg',
  'flash-icons/star-catcher.svg',
  'libretro-runner.html',
  'emulatorjs/data/loader.js',
  'emulatorjs/data/cores/fceumm-wasm.data',
  'emulatorjs/data/cores/fceumm-legacy-wasm.data',
  'emulatorjs/data/cores/fceumm-thread-wasm.data',
  'emulatorjs/data/cores/fceumm-thread-legacy-wasm.data',
  'emulatorjs/data/cores/reports/fceumm.json',
  'libretro-games/manifest.json',
  'libretro-games/input-save-demo.nes',
  'libretro-games/dmg-acid2.gb',
  'libretro-games/cgb-acid2.gbc',
  'libretro-games/stripes.gba',
  'libretro-games/acid2-LICENSE',
  'libretro-games/gba-tests-LICENSE',
  'libretro-games/CREDITS.md',
  'emulatorjs/data/cores/mgba-wasm.data',
  'emulatorjs/data/cores/mgba-thread-wasm.data',
  'emulatorjs/data/cores/mgba-legacy-wasm.data',
  'emulatorjs/data/cores/mgba-thread-legacy-wasm.data',
  'emulatorjs/data/cores/reports/mgba.json',
  'html5-games/manifest.json',
  'html5-games/demo/index.html',
  'html5/bridge.js',
]

const missing = requiredFiles.filter((entry) => !fs.existsSync(path.join(webRoot, entry)))
if (missing.length) {
  console.error(`移动端 Web 资源不完整，缺少: ${missing.join(', ')}`)
  process.exit(1)
}

const index = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8')
if (!index.includes('id="root"')) {
  console.error('移动端 Web 资源缺少 React root 节点')
  process.exit(1)
}

const bundleFiles = fs.readdirSync(path.join(webRoot, 'assets'))
  .filter((entry) => entry.endsWith('.js'))
  .map((entry) => fs.readFileSync(path.join(webRoot, 'assets', entry), 'utf8'))
if (!bundleFiles.some((content) => content.includes('viewportMode') && content.includes('keyboard-height'))) {
  console.error('移动端 Web 资源缺少响应式控制器')
  process.exit(1)
}

console.log(`移动端 Web 资源校验通过: ${webRoot}`)
console.log(`资源大小: ${formatBytes(directorySize(webRoot))}`)

function directorySize(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).reduce((total, entry) => {
    const target = path.join(directory, entry.name)
    return total + (entry.isDirectory() ? directorySize(target) : fs.statSync(target).size)
  }, 0)
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}
