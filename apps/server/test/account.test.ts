import { describe, expect, it } from 'vitest'
import { AccountInputError, bearerToken, createAccount, editAccount, hashToken, publicAccount } from '../src/account/account.js'

describe('device accounts', () => {
  it('creates an id, a name and a hashed token', () => {
    const { account, token, record } = createAccount({ name: ' 阿潮 ', avatar: 'witch' })
    expect(account.name).toBe('阿潮')
    expect(account.avatar).toBe('witch')
    expect(account.id.startsWith('u_')).toBe(true)
    expect(record.token_hash).toBe(hashToken(token))
    expect(JSON.stringify(record)).not.toContain(token)
  })

  it('rejects empty names and unknown avatar shapes', () => {
    expect(() => createAccount({ name: '   ' })).toThrow(AccountInputError)
    expect(() => createAccount({ name: '阿潮', avatar: 'Not An Avatar!' })).toThrow(AccountInputError)
    expect(createAccount({ name: '阿潮' }).account.avatar).toBe('knight')
  })

  it('edits only the fields provided and keeps the id', () => {
    const { account } = createAccount({ name: '阿潮', avatar: 'fox' })
    const next = editAccount(account, { name: '小潮' })
    expect(next.name).toBe('小潮')
    expect(next.avatar).toBe('fox')
    expect(next.id).toBe(account.id)
    expect(next.updated_at >= account.updated_at).toBe(true)
  })

  it('never exposes the token hash to the client', () => {
    const { record } = createAccount({ name: '阿潮', avatar: 'bunny' })
    expect(Object.hasOwn(publicAccount(record), 'token_hash')).toBe(false)
  })

  it('reads a bearer token only in the expected shape', () => {
    expect(bearerToken('Bearer abcdefghijklmnop')).toBe('abcdefghijklmnop')
    expect(bearerToken('bearer abcdefghijklmnop')).toBeNull()
    expect(bearerToken('Bearer short')).toBeNull()
    expect(bearerToken(undefined)).toBeNull()
  })
})