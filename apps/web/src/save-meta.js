// Save milestones: a star and a short tag per slot, kept with the slot identity rather than its (changeable) id.
export const SAVE_META_KEY = 'xiaochao.save-meta.v1'
export const SAVE_TAG_MAX = 20
const MAX_ENTRIES = 2000

export function saveMetaKey(row) {
  return `${row?.platform || ''}\n${row?.gameKey || ''}\n${row?.slot || ''}`
}

function readAll(storage) {
  try {
    const value = JSON.parse(storage?.getItem(SAVE_META_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

function writeAll(value, storage) {
  const entries = Object.entries(value)
    .sort((a, b) => Number(b[1]?.updatedAt || 0) - Number(a[1]?.updatedAt || 0))
    .slice(0, MAX_ENTRIES)
  try { storage?.setItem(SAVE_META_KEY, JSON.stringify(Object.fromEntries(entries))) } catch {}
}

export function getSaveMeta(row, storage = globalThis.localStorage) {
  const item = readAll(storage)[saveMetaKey(row)] || {}
  return { starred: item.starred === true, tag: typeof item.tag === 'string' ? item.tag : '', updatedAt: Number(item.updatedAt) || 0 }
}

/** `row`: { platform, gameKey, slot }. Empty stars and tags delete the entry so only real marks remain. */
export function setSaveMeta(row, patch, storage = globalThis.localStorage, now = Date.now) {
  const key = saveMetaKey(row)
  const all = readAll(storage)
  const current = getSaveMeta(row, storage)
  const next = {
    starred: patch.starred === undefined ? current.starred : patch.starred === true,
    tag: patch.tag === undefined ? current.tag : String(patch.tag ?? '').trim().slice(0, SAVE_TAG_MAX),
    updatedAt: now(),
  }
  if (!next.starred && !next.tag) delete all[key]
  else all[key] = next
  writeAll(all, storage)
  return next
}

/** How many valid entries a package carries, for the import preview. */
export function countSaveMeta(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0
  return Object.values(value).filter((item) => item && typeof item === 'object' && (item.starred === true || String(item.tag || '').trim())).length
}

export function exportSaveMeta(storage = globalThis.localStorage) {
  return readAll(storage)
}

/** Merges a package's marks without replacing a newer local mark; validates shape and lengths. */
export function importSaveMeta(value, storage = globalThis.localStorage) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0
  const all = readAll(storage)
  let merged = 0
  for (const [key, item] of Object.entries(value)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const incoming = {
      starred: item.starred === true,
      tag: typeof item.tag === 'string' ? item.tag.trim().slice(0, SAVE_TAG_MAX) : '',
      updatedAt: Number(item.updatedAt) || 0,
    }
    if (!incoming.starred && !incoming.tag) continue
    const local = all[key]
    if (local && Number(local.updatedAt || 0) > incoming.updatedAt) continue
    all[key] = incoming
    merged += 1
  }
  writeAll(all, storage)
  return merged
}