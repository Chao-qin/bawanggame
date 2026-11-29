import fs from 'node:fs'

const root = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const packages = ['apps/web/package.json', 'apps/server/package.json', 'apps/mobile/package.json']
for (const path of packages) {
  const pkg = JSON.parse(fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error(`${path} has invalid version ${pkg.version}`)
}
if (!/^\d+\.\d+\.\d+$/.test(root.version)) throw new Error(`root package has invalid version ${root.version}`)
console.log(`Release version: ${root.version}`)
