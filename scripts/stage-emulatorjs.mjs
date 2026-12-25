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

// Deterministic frame-sync netplay needs to pause EmulatorJS's realtime main loop and advance exactly one core frame
// per lockstep tick. The pinned core bundles keep their Emscripten MainLoop in a closure, so stage a small hook into the
// copied frontend: expose pause/step on Module and honour window.__XIAOCHAO_MANUAL_LOOP__ during startGame().
const emulatorPath = join(target, 'src', 'emulator.js')
let emulatorSource = await readFile(emulatorPath, 'utf8')
const initAnchor = '    initGameCore(js, wasm, thread) {\n        let script = this.createElement("script");\n        script.src = URL.createObjectURL(new Blob([js], { type: "application/javascript" }));'
const initReplacement = `    initGameCore(js, wasm, thread) {
        if (typeof js !== "string") js = new TextDecoder().decode(js);
        const hook = ';{const __originalRunIter=MainLoop.runIter.bind(MainLoop);const __originalRAF=MainLoop.requestAnimationFrame.bind(MainLoop);let __manual=false;MainLoop.runIter=function(func){if(__manual)return;return __originalRunIter(func)};MainLoop.requestAnimationFrame=function(func){return __originalRAF(function(){if(__manual)return;func()})};Module["__xiaochao"]={pause(){__manual=true;MainLoop.scheduler=function(){};MainLoop.running=false},resume(){__manual=false},step(){if(!MainLoop.func)return false;__originalRunIter(MainLoop.func);return true}};};';
        if (!js.includes("return moduleRtn;")) {
            if (window.__XIAOCHAO_MANUAL_LOOP__) throw new Error("core bundle does not expose moduleRtn for frame-sync hook");
        } else {
            const timerA = "var safeSetTimeout=(func,timeout)=>setTimeout(()=>{callUserCallback(func)},timeout);";
            const timerB = "var safeSetTimeout=(func,timeout)=>{runtimeKeepalivePush();return setTimeout(()=>{runtimeKeepalivePop();callUserCallback(func)},timeout)};";
            if (js.includes(timerA)) js = js.replace(timerA, "var safeSetTimeout=(func,timeout)=>{if(window.__XIAOCHAO_MANUAL_LOOP__)return 0;return setTimeout(()=>{callUserCallback(func)},timeout)};");
            else if (js.includes(timerB)) js = js.replace(timerB, "var safeSetTimeout=(func,timeout)=>{if(window.__XIAOCHAO_MANUAL_LOOP__)return 0;runtimeKeepalivePush();return setTimeout(()=>{runtimeKeepalivePop();callUserCallback(func)},timeout)};");
            else if (window.__XIAOCHAO_MANUAL_LOOP__) throw new Error("core bundle does not expose safeSetTimeout for frame-sync hook");
            js = js.replace("return moduleRtn;", hook + "\\n  return moduleRtn;");
        }
        let script = this.createElement("script");
        script.src = URL.createObjectURL(new Blob([js], { type: "application/javascript" }));`
const startAnchor = '            this.Module.resumeMainLoop();'
const startReplacement = '            if (window.__XIAOCHAO_MANUAL_LOOP__ && this.Module.__xiaochao) { this.Module.__xiaochao.pause(); this.paused = true; } else this.Module.resumeMainLoop();'
// A local ROM is handed in as a parent-owned blob URL and reused when the runner reloads (frame-sync start/epoch). Keep
// that URL alive for the whole player lifetime; the parent revokes it when the game unmounts.
const revokeAnchor = '                    if (path.startsWith("blob:")) URL.revokeObjectURL(path);'
const revokeReplacement = '                    if (path.startsWith("blob:") && path !== this.config.gameUrl) URL.revokeObjectURL(path);'
if (!emulatorSource.includes(initAnchor) || !emulatorSource.includes(startAnchor) || !emulatorSource.includes(revokeAnchor)) {
  throw new Error('EmulatorJS frontend shape changed; update scripts/stage-emulatorjs.mjs frame-sync hook')
}
emulatorSource = emulatorSource.replace(initAnchor, initReplacement).replace(startAnchor, startReplacement).replace(revokeAnchor, revokeReplacement)
await writeFile(emulatorPath, emulatorSource)

// Frame-sync rooms must boot with blank cartridge RAM: never mount the device's persistent IDBFS save directory.
const gameManagerPath = join(target, 'src', 'GameManager.js')
let gameManagerSource = await readFile(gameManagerPath, 'utf8')
const mountAnchor = `    mountFileSystems() {
        return new Promise(async resolve => {
            this.mkdir("/data");
            this.mkdir("/data/saves");
            this.FS.mount(this.FS.filesystems.IDBFS, { autoPersist: true }, "/data/saves");
            this.FS.syncfs(true, resolve);
        });
    }`
const mountReplacement = `    mountFileSystems() {
        return new Promise(async resolve => {
            this.mkdir("/data");
            this.mkdir("/data/saves");
            if (window.__XIAOCHAO_MANUAL_LOOP__) { resolve(); return; }
            this.FS.mount(this.FS.filesystems.IDBFS, { autoPersist: true }, "/data/saves");
            this.FS.syncfs(true, resolve);
        });
    }`
const unmountAnchor = '            this.FS.unmount("/data/saves");'
const unmountReplacement = '            try { this.FS.unmount("/data/saves"); } catch {}'
if (!gameManagerSource.includes(mountAnchor) || !gameManagerSource.includes(unmountAnchor)) {
  throw new Error('EmulatorJS GameManager shape changed; update scripts/stage-emulatorjs.mjs save isolation')
}
gameManagerSource = gameManagerSource.replace(mountAnchor, mountReplacement).replace(unmountAnchor, unmountReplacement)
await writeFile(gameManagerPath, gameManagerSource)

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