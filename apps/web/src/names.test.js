import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RUNTIMES, runtimeLabel } from './keyboard/schemes.js'
import { KEYBOARD_FAMILIES, SCREEN_KEYPADS } from './keyboard/system.js'
import { TAB_NAMES } from './names.js'

const root = path.dirname(fileURLToPath(import.meta.url))
const repo = path.join(root, '../../..')
const OUTSIDE = /52java|52emu|7k7k|4399|j2me|冒泡|斯凯|flash|ruffle|adobe|\bjava\b|\bmrp\b|vmrp|\bT9\b|nokia|诺基亚|三星|西门子|摩托罗拉|konva|github|safari|chrome|android|iphone/i

/** A source without its comments, each kept as blank so that line numbers stay. */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|(^|[\s{(,;])\/\/[^\n]*/g, (comment, before = '') => before + comment.slice(before.length).replace(/[^\n]/g, ''))
}

/** Text a player reads: strings, templates and JSX text, with the code in `${…}` and `{…}` left out. */
function texts(source) {
  const found = []
  for (const [, , text] of source.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) found.push(text.replace(/\$\{[^}]*\}/g, ''))
  for (const [, text] of source.matchAll(/[>}]([^<>{}=;`'"]+)(?=[<{])/g)) found.push(text)
  return found
}

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return sources(file)
    return /\.jsx?$/.test(entry.name) && !/\.test\.js$/.test(entry.name) ? [file] : []
  })
}

test('no text on screen names an outside brand, technology or source site', () => {
  const named = sources(root).flatMap((file) => texts(withoutComments(fs.readFileSync(file, 'utf8')))
    .filter((text) => /\p{Script=Han}/u.test(text) && OUTSIDE.test(text))
    .map((text) => `${path.relative(root, file)}: ${text.trim().slice(0, 80)}`))
  assert.deepEqual(named, [])
})

test('the page description and the installed app name none either', () => {
  for (const file of ['apps/web/public/manifest.webmanifest', 'apps/web/index.html']) {
    const text = fs.readFileSync(path.join(repo, file), 'utf8').split('\n').filter((line) => /description|"name"|short_name|<title>/.test(line)).join('\n')
    assert.doesNotMatch(text, OUTSIDE)
  }
})

test('one set of names everywhere', () => {
  assert.deepEqual(RUNTIMES.map(([id]) => runtimeLabel(id)), ['手机游戏', '社区游戏', '网页游戏'])
  for (const [id, label] of RUNTIMES) assert.equal(TAB_NAMES[id], label)
  for (const { name, runtimeLabel: label = '' } of [...Object.values(KEYBOARD_FAMILIES), ...SCREEN_KEYPADS]) assert.doesNotMatch(name + label, OUTSIDE)
})
