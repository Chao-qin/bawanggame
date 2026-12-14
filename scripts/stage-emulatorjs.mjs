// Copies the EmulatorJS browser frontend from the installed package and the pinned FCEUmm core into the web public
// folder. Generated files stay out of git; the runner HTML and core binary are tracked.
import { copyFile, cp, mkdir, rm } from 'node:fs/promises'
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
console.log('staged EmulatorJS data -> apps/web/public/emulatorjs/data')
