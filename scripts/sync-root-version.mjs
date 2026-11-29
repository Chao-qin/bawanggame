import fs from 'node:fs'

const rootPath = new URL('../package.json', import.meta.url)
const root = JSON.parse(fs.readFileSync(rootPath, 'utf8'))
const packagePaths = ['apps/web/package.json', 'apps/server/package.json', 'apps/mobile/package.json']

function versionParts(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (!match) throw new Error(`Invalid package version: ${version}`)
  return match.slice(1).map(Number)
}

function compare(a, b) {
  const left = versionParts(a)
  const right = versionParts(b)
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i]
  }
  return 0
}

const versions = packagePaths.map((path) => JSON.parse(fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')).version)
const next = versions.reduce((highest, version) => compare(version, highest) > 0 ? version : highest, root.version)
if (root.version !== next) {
  root.version = next
  fs.writeFileSync(rootPath, `${JSON.stringify(root, null, 2)}\n`)
  console.log(`Root package version updated to ${next}`)
} else {
  console.log(`Root package version remains ${root.version}`)
}
