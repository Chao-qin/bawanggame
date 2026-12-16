import { createHash, randomBytes, randomUUID } from 'node:crypto'

/** A device account: an id, a name, an avatar and a bearer token. No password, no email — the token is the key. */
export interface Account {
  id: string
  name: string
  avatar: string
  created_at: string
  updated_at: string
}

export interface AccountRecord extends Account {
  token_hash: string
}

export const ACCOUNT_NAME_MAX = 12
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

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function createAccount(input: Record<string, unknown>) {
  const now = new Date().toISOString()
  const token = randomBytes(24).toString('base64url')
  const account: Account = {
    id: `u_${randomUUID().replace(/-/g, '').slice(0, 20)}`,
    name: normalizeName(input.name),
    avatar: normalizeAvatar(input.avatar),
    created_at: now,
    updated_at: now,
  }
  return { account, token, record: { ...account, token_hash: hashToken(token) } as AccountRecord }
}

export function editAccount(account: Account, input: Record<string, unknown>) {
  const next: Account = { ...account, updated_at: new Date().toISOString() }
  if ('name' in input) next.name = normalizeName(input.name)
  if ('avatar' in input) next.avatar = normalizeAvatar(input.avatar)
  return next
}

export function publicAccount(record: AccountRecord): Account {
  const { token_hash: _ignored, ...account } = record
  return account
}

export function bearerToken(header: string | undefined) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{16,128})$/.exec(header || '')
  return match ? match[1] : null
}