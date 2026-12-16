// Local player profile: a display name and a colour, kept in this browser. There is no account and nothing is uploaded.
export const PROFILE_KEY = 'xiaochao.profile.v1'
export const NAME_MAX = 12

// The mascots in components/PlayerAvatar.jsx. Older profiles stored a colour id; those ids stay valid and are drawn as
// the mascot that replaced them, so nobody's avatar disappears after the update.
export const AVATARS = [
  { id: 'knight', label: '像素勇者' },
  { id: 'dino', label: '小恐龙' },
  { id: 'joy', label: '街机摇杆' },
  { id: 'pac', label: '吃豆' },
  { id: 'octo', label: '章鱼船长' },
  { id: 'astro', label: '太空猫' },
  { id: 'turtle', label: '乌龟' },
  { id: 'ghost', label: '小幽灵' },
  { id: 'witch', label: '小魔女' },
  { id: 'fox', label: '小狐狸' },
  { id: 'bunny', label: '兔兔' },
  { id: 'fairy', label: '花精灵' },
  { id: 'star', label: '星星' },
  { id: 'mermaid', label: '人鱼' },
  { id: 'deer', label: '小鹿' },
  { id: 'angel', label: '小天使' },
]
const LEGACY_AVATARS = ['teal', 'coral', 'violet', 'lime', 'rose', 'amber']

export const DEFAULT_PROFILE = { name: '游客玩家', avatar: 'knight' }
const AVATAR_IDS = new Set([...AVATARS.map(({ id }) => id), ...LEGACY_AVATARS])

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