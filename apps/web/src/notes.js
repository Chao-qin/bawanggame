// Per-game notes: the player's own攻略/备忘, kept in this browser, capped so one long paste cannot fill storage.
export const NOTES_KEY = 'xiaochao.notes.v1'
export const NOTE_MAX = 2000

export function noteKey(game) {
  return `${game?.kind || ''}:${game?.local ? 'local' : 'server'}:${game?.file || ''}`
}

function readAll(storage) {
  try {
    const value = JSON.parse(storage?.getItem(NOTES_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

function writeAll(storage, value) {
  try { storage?.setItem(NOTES_KEY, JSON.stringify(value)) } catch {}
}

export function readNote(game, storage = globalThis.localStorage) {
  return String(readAll(storage)[noteKey(game)]?.text || '')
}

/** An empty note deletes the entry, so the list only holds real notes. */
export function writeNote(game, text, storage = globalThis.localStorage, now = Date.now) {
  const key = noteKey(game)
  const value = String(text ?? '').trim().slice(0, NOTE_MAX)
  const all = readAll(storage)
  if (!value) delete all[key]
  else all[key] = { text: value, at: now() }
  writeAll(storage, all)
  return value
}

export function removeNote(game, storage = globalThis.localStorage) {
  const all = readAll(storage)
  delete all[noteKey(game)]
  writeAll(storage, all)
}

/** Every note with its key and saved time, for weekly challenges and reports. */
export function listNotes(storage = globalThis.localStorage) {
  return Object.entries(readAll(storage)).map(([key, value]) => ({ key, text: String(value?.text || ''), at: Number(value?.at) || 0 }))
}

export function noteCount(storage = globalThis.localStorage) {
  return Object.keys(readAll(storage)).length
}