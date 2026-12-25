import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(mobileRoot, '../..')
const generatedSite = path.join(repoRoot, 'site-deploy')
const target = path.join(mobileRoot, 'web')
const androidAssetsTarget = path.join(mobileRoot, 'android/app/src/main/assets/web')

const mrpVendor = path.join(repoRoot, 'maopao-revival/vendor/vmrp.github.io')
if (!fs.existsSync(path.join(mrpVendor, 'vmrp_v1.0/fs')) || !fs.existsSync(path.join(mrpVendor, 'public/mrps'))) {
  throw new Error('缺少冒泡运行时资源，请先按 maopao-revival/README.md 克隆 vendor/vmrp.github.io')
}

console.log('构建 React Web 应用...')
const buildEnv = { ...process.env }
if (process.env.MOBILE_52JAVA_API_BASE) buildEnv.VITE_52JAVA_API_BASE = process.env.MOBILE_52JAVA_API_BASE
execFileSync('pnpm', ['build'], { cwd: repoRoot, env: buildEnv, stdio: 'inherit' })
console.log('打包模拟器运行时和游戏资源...')
execFileSync('pnpm', ['run', 'pack'], { cwd: repoRoot, stdio: 'inherit' })

if (!fs.existsSync(generatedSite)) {
  throw new Error(`找不到 Web 打包目录: ${generatedSite}`)
}

fs.rmSync(target, { recursive: true, force: true })
fs.cpSync(generatedSite, target, { recursive: true })
const revision = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
// The marker hashes the built page, which names every asset (JS and CSS): a rebuild of the same commit with different
// assets must still reach the phone, or an installed app keeps serving the copy it unpacked last time.
const page = fs.readFileSync(path.join(target, 'index.html'))
const bundle = createHash('sha256').update(page).digest('hex').slice(0, 10)
fs.writeFileSync(path.join(target, 'mobile-resource-version'), `${revision}-${bundle}\n`, 'utf8')
const jarRoot = path.join(target, 'jar')
const jarReader = { Blob, TextDecoder, DecompressionStream, Response }
runInNewContext(fs.readFileSync(path.join(repoRoot, 'runtime/j2me/config/localjars.js'), 'utf8'), jarReader)
const jarEntries = fs.readdirSync(jarRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.jar'))
  .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
const jarManifest = []
// The desktop server extracts JAR icons on request (/__icon); the package has no server, so they are written out here.
const iconRoot = path.join(target, 'jar-icons')
for (const entry of jarEntries) {
  const bytes = await fs.promises.readFile(path.join(jarRoot, entry.name))
  let metadata = { name: entry.name.replace(/\.jar$/i, ''), vendor: '' }
  let iconUrl = null
  try {
    const { name, suiteName, vendor, version, icon } = await jarReader.LocalJars.describe(entry.name, new Uint8Array(bytes).buffer)
    metadata = { name, suiteName, vendor, version }
    if (icon && icon.size) {
      const iconFile = `${entry.name.replace(/\.jar$/i, '')}.png`
      fs.mkdirSync(iconRoot, { recursive: true })
      fs.writeFileSync(path.join(iconRoot, iconFile), Buffer.from(await icon.arrayBuffer()))
      iconUrl = `/jar-icons/${encodeURIComponent(iconFile)}`
    }
  } catch (_) {}
  jarManifest.push({ ...metadata, kind: 'j2me', file: entry.name, size: bytes.length, icon: false, iconUrl })
}
fs.writeFileSync(path.join(target, 'jar-manifest.json'), `${JSON.stringify(jarManifest)}\n`, 'utf8')
fs.rmSync(androidAssetsTarget, { recursive: true, force: true })
fs.cpSync(target, androidAssetsTarget, { recursive: true })
execFileSync(process.execPath, [path.join(mobileRoot, 'scripts/verify-web-assets.mjs')], { stdio: 'inherit' })
console.log(`移动端 Web 资源已生成: ${target}`)
