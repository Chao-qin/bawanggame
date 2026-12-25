import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

/**
 * A player account: a stable id, a display name, an avatar, a username and a password. Sessions are bearer tokens:
 * the server keeps only their hashes, and an account may be signed in on several devices at once.
 */
export interface Account {
  id: string
  name: string
  avatar: string
  username: string | null
  created_at: string
  updated_at: string
}

export interface AccountRecord extends Account {
  password: string | null
  token_hashes: string[]
  /** A device account from before usernames existed. Read, then migrated into `token_hashes`. */
  token_hash?: string
}

export const ACCOUNT_NAME_MAX = 12
export const USERNAME_MIN = 3
export const USERNAME_MAX = 20
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128
export const SESSION_LIMIT = 8

const USERNAME = /^[a-z0-9_]+$/
const AVATAR = /^[a-z][a-z-]{1,15}$/

export class AccountInputError extends Error {
  constructor(readonly field: string) { super(`Invalid account field: ${field}`); this.name = 'AccountInputError' }
}

const length = (text: string) => [...text].length

export function normalizeName(value: unknown) {
  if (typeof value !== 'string') throw new AccountInputError('name')
  const name = value.replace(/\s+/g, ' ').trim()
  if (!name || length(name) > ACCOUNT_NAME_MAX) throw new AccountInputError('name')
  return name
}

export function normalizeAvatar(value: unknown) {
  if (value == null || value === '') return 'knight'
  if (typeof value !== 'string' || !AVATAR.test(value)) throw new AccountInputError('avatar')
  return value
}

/** Usernames are case-insensitive; the stored form is lower-case. */
export function normalizeUsername(value: unknown) {
  if (typeof value !== 'string') throw new AccountInputError('username')
  const username = value.trim().toLowerCase()
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX || !USERNAME.test(username)) {
    throw new AccountInputError('username')
  }
  return username
}

/** Spaces are legal in a password; only the length is enforced (code points, so an emoji counts as one). */
export function normalizePassword(value: unknown) {
  if (typeof value !== 'string') throw new AccountInputError('password')
  const size = length(value)
  if (size < PASSWORD_MIN || size > PASSWORD_MAX) throw new AccountInputError('password')
  return value
}

/** scrypt with a per-account salt; the encoded form is `scrypt$<salt>$<key>` (both base64url). */
export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await scrypt(password.normalize('NFKC'), salt, 64)
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string | null | undefined) {
  if (typeof stored !== 'string') return false
  const [scheme, salt, key] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !key) return false
  let expected: Buffer
  try { expected = Buffer.from(key, 'base64url') } catch { return false }
  if (expected.length !== 64) return false
  const actual = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64url'), expected.length)
  return timingSafeEqual(actual, expected)
}

export function newToken() {
  return randomBytes(24).toString('base64url')
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

/** Every live session of a record, legacy single-token accounts included. */
export function tokenHashes(record: AccountRecord) {
  const hashes = Array.isArray(record.token_hashes) ? record.token_hashes : []
  return record.token_hash && !hashes.includes(record.token_hash) ? [...hashes, record.token_hash] : hashes
}

/** Old device accounts have no username/password; every read goes through this so the shapes stay uniform. */
export function normalizeRecord(record: Partial<AccountRecord>): AccountRecord {
  return {
    id: String(record.id || ''),
    name: String(record.name || ''),
    avatar: String(record.avatar || 'knight'),
    username: typeof record.username === 'string' ? record.username : null,
    created_at: String(record.created_at || ''),
    updated_at: String(record.updated_at || record.created_at || ''),
    password: typeof record.password === 'string' ? record.password : null,
    token_hashes: tokenHashes(record as AccountRecord),
    ...(record.token_hash ? { token_hash: record.token_hash } : {}),
  }
}

export async function createAccount(input: Record<string, unknown>) {
  const username = normalizeUsername(input.username)
  const password = normalizePassword(input.password)
  const now = new Date().toISOString()
  const token = newToken()
  const account: Account = {
    id: `u_${randomUUID().replace(/-/g, '').slice(0, 20)}`,
    name: input.name == null ? username : normalizeName(input.name),
    avatar: normalizeAvatar(input.avatar),
    username,
    created_at: now,
    updated_at: now,
  }
  const record: AccountRecord = { ...account, password: await hashPassword(password), token_hashes: [hashToken(token)] }
  return { account, token, record }
}

/** Adds a session token to an account, keeping the newest SESSION_LIMIT sessions. */
export function addToken(record: AccountRecord, token: string) {
  const hash = hashToken(token)
  return [hash, ...tokenHashes(record).filter((item) => item !== hash)].slice(0, SESSION_LIMIT)
}

export function removeToken(record: AccountRecord, token: string) {
  const hash = hashToken(token)
  return tokenHashes(record).filter((item) => item !== hash)
}

export function editAccount(account: Account, input: Record<string, unknown>) {
  const next: Account = { ...account, updated_at: new Date().toISOString() }
  if ('name' in input) next.name = normalizeName(input.name)
  if ('avatar' in input) next.avatar = normalizeAvatar(input.avatar)
  return next
}

export function publicAccount(record: AccountRecord): Account {
  const { password: _password, token_hashes: _tokens, token_hash: _legacy, ...account } = record
  return account
}

export function bearerToken(header: string | undefined) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{16,128})$/.exec(header || '')
  return match ? match[1] : null
}