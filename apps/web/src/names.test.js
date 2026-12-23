import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAst, transformWithEsbuild } from 'vite'
import { RUNTIMES, runtimeLabel } from './keyboard/schemes.js'
import { KEYBOARD_FAMILIES, SCREEN_KEYPADS } from './keyboard/system.js'
import { before, shownText, TAB_NAMES } from './names.js'

const root = path.dirname(fileURLToPath(import.meta.url))
const repo = path.join(root, '../../..')
const OUTSIDE = /52java|52emu|7k7k|4399|j2me|冒泡社区|斯凯|flash\s*保存计划|flashpoint|ruffle|adobe|\bmrp\b|vmrp|\bT9\b|nokia|诺基亚|三星|西门子|摩托罗拉|konva|github|safari|chrome|android|iphone|\bMIDlet\b|\bMIDP\b|\bCLDC\b|\bRMS\b|\bMIDI\b|\bJIT\b|\bWASM\b/i

// Text a player reads without Han characters is told by where it stands: what an element contains or is labelled with, and
// what an error says.
const TEXT_PROPS = new Set(['children', 'title', 'label', 'aria-label', 'accessibleLabel', 'placeholder', 'alt', 'message', 'hint', 'text', 'content', 'confirmText', 'cancelText', 'description', 'error', 'textContent'])

const CARRIES = new Set(['ArrayExpression', 'ConditionalExpression', 'LogicalExpression', 'TemplateLiteral', 'BinaryExpression'])

// What these hold is always words, even one that looks like an identifier.
const WORD_PROPS = new Set(['children', 'title', 'aria-label', 'placeholder', 'alt'])

/** Every string of a syntax tree as { text, shown }, also those inside templates. */
function strings(node, shown, found) {
  if (Array.isArray(node)) {
    // [value, label] pairs of a choice: the label is read.
    node.forEach((item, index) => strings(item, shown || (index > 0 && node.length === 2), found))
    return found
  }
  if (!node || typeof node.type !== 'string') return found
  if (node.type === 'ImportDeclaration' || (node.type === 'BinaryExpression' && node.operator !== '+')) return found
  if (node.type === 'Literal' && typeof node.value === 'string') found.push({ text: node.value, shown })
  else if (node.type === 'TemplateElement') found.push({ text: node.value.cooked || '', shown })
  else if (node.type === 'Property') strings(node.value, WORD_PROPS.has(node.key.name ?? node.key.value) ? 'word' : shown || TEXT_PROPS.has(node.key.name ?? node.key.value), found)
  else if (node.type === 'NewExpression' && node.callee.name === 'Error') strings(node.arguments, true, found)
  else if (node.type === 'CallExpression' && ['tr', 'txt', 'toast'].includes(node.callee.name)) strings(node.arguments, true, found)
  else for (const [key, value] of Object.entries(node)) if (key !== 'type' && value && typeof value === 'object') strings(value, shown && CARRIES.has(node.type), found)
  return found
}

async function outsideNames(file, source) {
  const { code } = await transformWithEsbuild(source, file, { jsx: 'automatic', sourcemap: false, target: 'esnext' })
  return strings(parseAst(code), false, []).filter(({ text, shown }) => (shown || /\p{Script=Han}/u.test(text)) && OUTSIDE.test(text) && (shown === 'word' || !CODE.test(text))).map(({ text }) => text.trim().slice(0, 80))
}

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(file)
    return /\.(jsx?|tsx?)$/.test(entry.name) && !/\.(test|d)\.[jt]sx?$/.test(entry.name) ? [file] : []
  })
}

const RUNTIME = ['panel', 'files', 'saves', 'screen', 'ui-feedback', 'btroom', 'touch-layout', 'keypad-canvas', 'config/settings', 'config/localjars', 'kernel/main'].map((name) => `runtime/j2me/${name}.js`)
// An identifier, a code, a file type, a manifest attribute or an address, not a word.
const CODE = /^(https?:\/\/|\.?[a-z][\w.,:/+-]*$|[\w-]*MIDlet-[\w-]+$)/

test('no text on screen names an outside brand, technology or source site', async () => {
  const files = [root, 'apps/server/src', 'apps/mobile/src'].flatMap((dir) => sources(path.resolve(repo, dir)))
    .concat(['apps/mobile/App.tsx', 'runtime/mrp/mrp-runtime.js', ...RUNTIME].map((file) => path.join(repo, file)))
  const named = []
  for (const file of files) {
    for (const text of await outsideNames(file, fs.readFileSync(file, 'utf8'))) named.push(`${path.relative(repo, file)}: ${text}`)
  }
  assert.deepEqual(named, [])
})

test('the check itself finds names wherever text can stand', async () => {
  for (const source of [
    'const a = <p>J2ME</p>', 'const a = <p title={b ? "Ruffle" : ""} />', 'const a = `共 ${b ? "及 52java 存档" : ""}`', 'const a = `x ${b ? `正在用 T9 键盘` : ""}`',
    'throw new Error("Ruffle player not ready")', 'throw new Error(`加载失败: /ruffle/${b}`)', 'const a = { label: "J2ME" }', 'const items = [["nokia", "Nokia"]]', 'const a = tr("a", "b", "诺基亚")', 'const a = "来自 " + n + " Flash 保存计划"', 'const a = <p>冒泡社区</p>', 'const a = tr("a", "b", "机型 ") + "诺基亚手机"',
  ]) assert.equal((await outsideNames('probe.jsx', source)).length, 1, source)
  for (const source of ['const a = <p>Java 游戏、冒泡游戏和 Flash 游戏</p>', 'const kind = "flash"', 'fetch("/__52java/catalog")', '// Ruffle 菜单\nconst a = <p>菜单</p>']) assert.deepEqual(await outsideNames('probe.jsx', source), [], source)
})

test('the page description and the installed app name none either', () => {
  for (const file of ['apps/web/public/manifest.webmanifest', 'apps/web/index.html']) {
    const text = fs.readFileSync(path.join(repo, file), 'utf8').split('\n').filter((line) => /description|"name"|short_name|<title>/.test(line)).join('\n')
    assert.doesNotMatch(text, OUTSIDE)
  }
})

test('one set of names everywhere', () => {
  assert.deepEqual(RUNTIMES.map(([id]) => runtimeLabel(id)), ['Java 游戏', '冒泡游戏', 'Flash 游戏', 'NES / GB / GBC / GBA 游戏', 'HTML5 游戏'])
  for (const [id, label] of RUNTIMES) assert.equal(TAB_NAMES[id], label)
  for (const { name, runtimeLabel: label = '' } of [...Object.values(KEYBOARD_FAMILIES), ...SCREEN_KEYPADS]) assert.doesNotMatch(name + label, OUTSIDE)
})

test('a Latin name is set off from the Chinese text before it', () => {
  assert.deepEqual(['Java 游戏', '冒泡游戏'].map((name) => before('所有', name)), ['所有 Java 游戏', '所有冒泡游戏'])
})

test('the platform company is not shown as the maker of a game, whatever the game data says', async () => {
  assert.deepEqual(['杭州斯凯', 'SkyMobi', '冒泡社区', '某某工作室', null, 7].map(shownText), ['', '', '', '某某工作室', '', ''])
  const { normalizeMrpEntry } = await import('./maopao.js')
  const { vendor, desc } = normalizeMrpEntry({ file: 'a.mrp', vendor: '斯凯', desc: '杭州斯凯应用列表。' })
  assert.deepEqual([vendor, desc], ['', ''])
  for (const file of ['maopao-revival/hall/manifest.json', 'maopao-revival/hall/index.html']) assert.doesNotMatch(fs.readFileSync(path.join(repo, file), 'utf8'), /斯凯|冒泡社区/)
})

test('no Chinese text runs into a Latin name', () => {
  for (const file of sources(root)) {
    const joined = fs.readFileSync(file, 'utf8').match(/\p{Script=Han}\$?\{(?:TAB_NAMES|RUNTIME_NAMES|runtimeLabel)\b/gu)
    assert.equal(joined, null, `${path.relative(repo, file)}: ${joined}`)
  }
})
