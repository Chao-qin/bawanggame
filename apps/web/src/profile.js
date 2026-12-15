// Local player profile: a display name and a colour, kept in this browser. There is no account and nothing is uploaded.
export const PROFILE_KEY = 'xiaochao.profile.v1'
export const NAME_MAX = 12

export const AVATARS = [
  { id: 'teal', label: '海玻璃' },
  { id: 'coral', label: '珊瑚' },
  { id: 'violet', label: '紫贝' },
  { id: 'lime', label: '青柠' },
  { id: 'rose', label: '玫瑰' },
  { id: 'amber', label: '琥珀' },
]

export const DEFAULT_PROFILE = { name: '游客玩家', avatar: 'teal' }
const AVATAR_IDS = new Set(AVATARS.map(({ id }) => id))

export function normalizeName(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return Array.from(text).slice(0, NAME_MAX).join('')
}

/** A name of only spaces is not a name: it falls back to the guest name instead of an empty profile. */
export function normalizeProfile(value) {
  return {
    name: normalizeName(value?.name) || DEFAULT_PROFILE.name,
    avatar: AVATAR_IDS.has(value?.avatar) ? value.avatar : DEFAULT_PROFILE.avatar,
  }
}

export function readProfile(storage = globalThis.localStorage) {
  let raw
  try { raw = storage?.getItem(PROFILE_KEY) } catch { return { ...DEFAULT_PROFILE } }
  if (!raw) return { ...DEFAULT_PROFILE }
  try { return normalizeProfile(JSON.parse(raw)) } catch { return { ...DEFAULT_PROFILE } }
}

export function writeProfile(value, storage = globalThis.localStorage) {
  const profile = normalizeProfile(value)
  try { storage?.setItem(PROFILE_KEY, JSON.stringify(profile)) } catch {}
  return profile
}

export function initialOf(name) {
  return Array.from(normalizeName(name) || DEFAULT_PROFILE.name)[0] || '游'
}