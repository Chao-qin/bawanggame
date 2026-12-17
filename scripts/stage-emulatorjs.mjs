// Copies the EmulatorJS browser frontend, the pinned FCEUmm and mGBA cores and the catalogue/ROMs into the web public folder.
// Generated files stay out of git; the runner HTML is tracked under runtime/libretro because apps/web/public is output.
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(root, 'apps', 'web', 'package.json'))
const frontend = join(dirname(require.resolve('@emulatorjs/emulatorjs/package.json')), 'data')
const corePackages = ['fceumm', 'mgba']
const target = join(root, 'apps', 'web', 'public', 'emulatorjs', 'data')
await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })
await cp(frontend, target, { recursive: true })

// The loader picks one variant at runtime (`-legacy` when WebGL2 is off, `-thread` when SharedArrayBuffer exists) and
// reads `reports/<core>.json` before that. Ship every file the pinned core package publishes so a first launch never
// falls back to cdn.emulatorjs.org, including offline in the APK.
const cores = join(target, 'cores')
await mkdir(cores, { recursive: true })
for (const name of corePackages) {
  const core = dirname(require.resolve(`@emulatorjs/core-${name}/package.json`))
  for (const file of await readdir(core)) {
    if (file.endsWith('.data')) await copyFile(join(core, file), join(cores, file))
  }
  await cp(join(core, 'reports'), join(cores, 'reports'), { recursive: true })
}


// The RN package has no Node server: ship the catalogue and ROMs so the libretro tab also works offline.
const gameRoot = join(root, 'games', 'libretro')
const gameTarget = join(root, 'apps', 'web', 'public', 'libretro-games')
await rm(gameTarget, { recursive: true, force: true })
await mkdir(gameTarget, { recursive: true })
const catalog = JSON.parse(await readFile(join(gameRoot, 'catalog.json'), 'utf8'))
const manifest = []
for (const game of catalog.games || []) {
  if (!game || typeof game.file !== 'string' || game.file.includes('..') || !/^[\w.-]+\.(nes|fds|unf|gb|gbc|gba)$/i.test(game.file)) continue
  const path = join(gameRoot, game.file)
  try {
    await copyFile(path, join(gameTarget, game.file))
    manifest.push({ ...game, size: (await stat(path)).size })
  } catch { /* the catalogue names a file that is not present */ }
}
for (const file of ['acid2-LICENSE', 'gba-tests-LICENSE', 'CREDITS.md']) {
  await copyFile(join(gameRoot, file), join(gameTarget, file))
}
await writeFile(join(gameTarget, 'manifest.json'), JSON.stringify(manifest) + '\n')

// The RN package has no Node server either. Ship the HTML5 catalogue and bridge; the server still scans games/html5
// on desktop, while the embedded host reads the generated manifest.
const html5Root = join(root, 'games', 'html5')
const html5Games = join(root, 'apps', 'web', 'public', 'html5-games')
await rm(html5Games, { recursive: true, force: true })
await mkdir(html5Games, { recursive: true })
await mkdir(join(root, 'apps', 'web', 'public', 'html5'), { recursive: true })
await copyFile(join(html5Root, 'bridge.js'), join(root, 'apps', 'web', 'public', 'html5', 'bridge.js'))
const html5Manifest = []
for (const entry of await readdir(html5Root, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) continue
  const folder = join(html5Root, entry.name)
  let index
  let meta
  try {
    index = await stat(join(folder, 'index.html'))
    meta = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8'))
  } catch { continue }
  const name = typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim().slice(0, 80) : entry.name
  const description = typeof meta.description === 'string' ? meta.description.trim().slice(0, 200) : ''
  const icon = typeof meta.icon === 'string' && /^[\w.-]+\.(svg|png|webp)$/i.test(meta.icon) ? `/html5-games/${entry.name}/${meta.icon}` : null
  const orientation = meta.orientation === 'portrait' || meta.orientation === 'landscape' ? meta.orientation : 'any'
  html5Manifest.push({ file: `${entry.name}/index.html`, name, description, icon, orientation, size: index.size })
  await cp(folder, join(html5Games, entry.name), { recursive: true })
}
html5Manifest.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
await writeFile(join(html5Games, 'manifest.json'), JSON.stringify(html5Manifest) + '\n')
// The runner is tracked under runtime/ because apps/web/public is build output.
await copyFile(join(root, 'runtime', 'libretro', 'libretro-runner.html'), join(root, 'apps', 'web', 'public', 'libretro-runner.html'))
console.log('staged EmulatorJS data -> apps/web/public/emulatorjs/data')