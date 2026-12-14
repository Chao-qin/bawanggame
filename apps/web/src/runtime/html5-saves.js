import { base64ToText, textToBase64 } from '../save-package.js'
import { HTML5_SAVE_PREFIX, html5SaveAtKey } from '../html5.js'

export const HTML5_FORMAT = 'xiaochao-html5-saves'

const store = () => { try { return globalThis.localStorage } catch { return null } }
const gameOf = (key) => key.slice(HTML5_SAVE_PREFIX.length)

/** Every HTML5 game save this origin holds. A save is one JSON value per game, written by the sandbox bridge. */
export function listHtml5Saves(storage = store()) {
  if (!storage) return []
  const rows = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key?.startsWith(HTML5_SAVE_PREFIX)) continue
    const raw = storage.getItem(key)
    let value
    try { value = JSON.parse(raw) } catch { continue }
    const file = gameOf(key)
    rows.push({ key, file, game: `html5:${file}`, value, at: Number(storage.getItem(html5SaveAtKey(file))) || 0, size: (raw || '').length })
  }
  return rows
}

export function removeHtml5Saves(key, storage = store()) {
  if (!storage) return false
  storage.removeItem(key)
  const file = gameOf(key)
  storage.removeItem(html5SaveAtKey(file))
  return true
}

export function exportHtml5Save(key, storage = store()) {
  const row = listHtml5Saves(storage).find((item) => item.key === key)
  if (!row) throw new Error('这个存档已经不存在')
  return {
    platform: 'html5', gameKey: row.file, gameName: row.file.replace(/\/index\.html$/i, ''),
    slot: '当前存档', kind: 'manual', at: row.at, format: HTML5_FORMAT, formatVersion: 1,
    files: [{ path: 'save.json', data: textToBase64(JSON.stringify(row.value)), encoding: 'utf8' }],
  }
}

export function importHtml5Save(payload, { name, storage = store() } = {}) {
  if (!storage) throw new Error('本机存储不可用')
  const file = String(payload?.gameKey || '')
  if (!file) throw new Error('存档包缺少游戏标识')
  const text = (payload.files || []).map((part) => (part.encoding === 'utf8' ? base64ToText(part.data) : '')).find((part) => part)
  if (text === undefined) throw new Error('存档包没有可读取的存档内容')
  let value
  try { value = JSON.parse(text) } catch { throw new Error('存档内容不是有效的 JSON') }
  storage.setItem(`${HTML5_SAVE_PREFIX}${file}`, JSON.stringify(value))
  storage.setItem(html5SaveAtKey(file), String(Number(payload.at) || Date.now()))
  return { key: `${HTML5_SAVE_PREFIX}${file}`, name: name || payload.slot || '当前存档' }
}
