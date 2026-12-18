import { describe, expect, it } from 'vitest'
import {
  AccountInputError,
  addToken,
  bearerToken,
  createAccount,
  editAccount,
  hashPassword,
  hashToken,
  normalizePassword,
  normalizeRecord,
  normalizeUsername,
  publicAccount,
  removeToken,
  tokenHashes,
  verifyPassword,
} from '../src/account/account.js'

describe('accounts with username and password', () => {
  it('creates an id, a name, an avatar, a hashed password and one session', async () => {
    const { account, token, record } = await createAccount({ username: ' Achao_1 ', password: 'secret-pass', name: ' 阿潮 ', avatar: 'witch' })
    expect(account.id.startsWith('u_')).toBe(true)
    expect(account.username).toBe('achao_1')
    expect(account.name).toBe('阿潮')
    expect(account.avatar).toBe('witch')
    expect(record.password).toMatch(/^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/)
    expect(JSON.stringify(record)).not.toContain('secret-pass')
    expect(tokenHashes(record)).toEqual([hashToken(token)])
  })

  it('uses the username as the display name when none is given', async () => {
    const { account } = await createAccount({ username: 'achao', password: 'secret-pass' })
    expect(account.name).toBe('achao')
    expect(account.avatar).toBe('knight')
  })

  it('checks a password against its hash and rejects the wrong one', async () => {
    const hash = await hashPassword('correct horse')
    expect(await verifyPassword('correct horse', hash)).toBe(true)
    expect(await verifyPassword('correct horsE', hash)).toBe(false)
    expect(await verifyPassword('correct horse', null)).toBe(false)
    expect(await verifyPassword('correct horse', 'plaintext')).toBe(false)
  })

  it('normalizes and validates usernames', () => {
    expect(normalizeUsername('  Achao_1 ')).toBe('achao_1')
    for (const bad of ['ab', 'a b', '名字', 'a'.repeat(21), '', null]) {
      expect(() => normalizeUsername(bad)).toThrow(AccountInputError)
    }
  })

  it('requires 8 to 128 characters but no other password rule', () => {
    expect(normalizePassword('12345678')).toBe('12345678')
    expect(normalizePassword('还有 空格 pass')).toBe('还有 空格 pass')
    expect(() => normalizePassword('1234567')).toThrow(AccountInputError)
    expect(() => normalizePassword('x'.repeat(129))).toThrow(AccountInputError)
  })

  it('keeps the newest sessions and can drop one', async () => {
    const { record, token } = await createAccount({ username: 'achao', password: 'secret-pass' })
    let next = record
    const tokens = [token]
    for (let index = 0; index < 10; index += 1) {
      const added = `token-${index}-${'x'.repeat(12)}`
      tokens.push(added)
      next = { ...next, token_hashes: addToken(next, added) }
    }
    expect(next.token_hashes).toHaveLength(8)
    expect(next.token_hashes[0]).toBe(hashToken(tokens[tokens.length - 1]))
    const after = removeToken(next, tokens[tokens.length - 1])
    expect(after).toHaveLength(7)
    expect(after).not.toContain(hashToken(tokens[tokens.length - 1]))
  })

  it('reads the single token of an account from before usernames existed', () => {
    const legacy = normalizeRecord({ id: 'u_1', name: '旧号', avatar: 'knight', token_hash: 'abc', created_at: '2026-01-01', updated_at: '2026-01-01' })
    expect(legacy.username).toBeNull()
    expect(legacy.password).toBeNull()
    expect(legacy.token_hashes).toEqual(['abc'])
    expect(tokenHashes(legacy)).toEqual(['abc'])
  })

  it('never exposes the password or the session hashes', async () => {
    const { record } = await createAccount({ username: 'achao', password: 'secret-pass' })
    const user = publicAccount(record)
    expect(user.username).toBe('achao')
    expect(Object.hasOwn(user, 'password')).toBe(false)
    expect(Object.hasOwn(user, 'token_hashes')).toBe(false)
    expect(Object.hasOwn(user, 'token_hash')).toBe(false)
  })

  it('edits only the fields provided and keeps the id and username', async () => {
    const { account } = await createAccount({ username: 'achao', password: 'secret-pass', name: '阿潮', avatar: 'fox' })
    const next = editAccount(account, { name: '小潮' })
    expect(next.name).toBe('小潮')
    expect(next.avatar).toBe('fox')
    expect(next.id).toBe(account.id)
    expect(next.username).toBe('achao')
    expect(next.updated_at >= account.updated_at).toBe(true)
  })

  it('reads a bearer token only in the expected shape', () => {
    expect(bearerToken('Bearer abcdefghijklmnop')).toBe('abcdefghijklmnop')
    expect(bearerToken('bearer abcdefghijklmnop')).toBeNull()
    expect(bearerToken('Bearer short')).toBeNull()
    expect(bearerToken(undefined)).toBeNull()
  })
})