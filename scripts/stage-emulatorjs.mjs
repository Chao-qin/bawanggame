// Copies the EmulatorJS browser frontend from the installed package and the pinned FCEUmm core into the web public
// folder. Generated files stay out of git; the runner HTML and core binary are tracked.
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(root, 'apps', 'web', 'package.json'))
const source = join(dirname(require.resolve('@emulatorjs/emulatorjs/package.json')), 'data')
const target = join(root, 'apps', 'web', 'public', 'emulatorjs', 'data')
await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })
await cp(source, target, { recursive: true })
await mkdir(join(target, 'cores'), { recursive: true })
await cp(join(root, 'runtime', 'libretro', 'emulatorjs', 'fceumm-wasm.data'), join(target, 'cores', 'fceumm-wasm.data'))
// The runner is tracked under runtime/ because apps/web/public is build output.
await copyFile(join(root, 'runtime', 'libretro', 'libretro-runner.html'), join(root, 'apps', 'web', 'public', 'libretro-runner.html'))
// The RN package has no Node server: ship the catalogue and ROMs so the libretro tab also works offline.
const gameRoot = join(root, 'games', 'libretro')
const gameTarget = join(root, 'apps', 'web', 'public', 'libretro-games')
await rm(gameTarget, { recursive: true, force: true })
await mkdir(gameTarget, { recursive: true })
const catalog = JSON.parse(await readFile(join(gameRoot, 'catalog.json'), 'utf8'))
const manifest = []
for (const game of catalog.games || []) {
  if (!game || typeof game.file !== 'string' || game.file.includes('/') || game.file.includes('..')) continue
  const path = join(gameRoot, game.file)
  try {
    await copyFile(path, join(gameTarget, game.file))
    manifest.push({ ...game, size: (await stat(path)).size })
  } catch { /* the catalogue names a file that is not present */ }
}
await writeFile(join(gameTarget, 'manifest.json'), JSON.stringify(manifest) + '\n')
console.log('staged EmulatorJS data -> apps/web/public/emulatorjs/data')
