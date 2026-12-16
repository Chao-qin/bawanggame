// The player's local identity: a stable device-scoped id plus the editable profile. No account, no password; the id is
// what ties posts, saves and sync together on this device.
import { readAccount } from './account.js'
import { readProfile, writeProfile } from './profile.js'

export const IDENTITY_KEY = 'xiaochao.identity.v1'
export const IDENTITY_EVENT = 'xiaochao:identity'
const ID_PATTERN = /^[A-Za-z0-9._:-]{6,64}$/

function randomId() {
  try {
    const uuid = globalThis.crypto?.randomUUID?.()
    if (uuid) return `u_${uuid.replace(/-/g, '').slice(0, 20)}`
  } catch {}
  return `u_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

function readStored(storage) {
  try {
    const raw = storage?.getItem(IDENTITY_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch { return null }
}

/** `{ id, joinedAt }`, created once per browser and then kept forever (a cleared site starts a new identity). */
export function readIdentity(storage = globalThis.localStorage) {
  // A registered device account is the identity: its id is what posts and saves point at.
  const account = readAccount(storage)
  if (account?.user?.id) {
    const profile = readProfile(storage)
    return { id: account.user.id, joinedAt: account.user.created_at || new Date().toISOString(), ...profile, registered: true }
  }
  const stored = readStored(storage)
  const id = typeof stored?.id === 'string' && ID_PATTERN.test(stored.id) ? stored.id : randomId()
  const joinedAt = typeof stored?.joinedAt === 'string' ? stored.joinedAt : new Date().toISOString()
  if (!stored || stored.id !== id || stored.joinedAt !== joinedAt) {
    try { storage?.setItem(IDENTITY_KEY, JSON.stringify({ id, joinedAt })) } catch {}
  }
  return { id, joinedAt, ...readProfile(storage), registered: false }
}

/** The author block the 游戏圈 API needs. */
export function authorOf(identity = readIdentity()) {
  return { id: identity.id, name: identity.name, avatar: identity.avatar }
}

/** Name/avatar edits also update the identity, so posts already published keep the same author id. */
export function writeIdentity(changes, storage = globalThis.localStorage) {
  const profile = writeProfile({ ...readProfile(storage), ...changes }, storage)
  const identity = readIdentity(storage)
  const next = { id: identity.id, joinedAt: identity.joinedAt, ...profile }
  try { globalThis.dispatchEvent?.(new CustomEvent(IDENTITY_EVENT, { detail: next })) } catch {}
  return next
}

/** `2026-12-17` joined date, and a short id people can quote when reporting something. */
export function identityMeta(identity = readIdentity()) {
  const joined = new Date(identity.joinedAt)
  const date = Number.isNaN(joined.getTime())
    ? '本机'
    : `${joined.getFullYear()} 年 ${joined.getMonth() + 1} 月加入`
  return { joined: date, shortId: identity.id.replace(/^u_/, '').slice(0, 8).toUpperCase() }
}