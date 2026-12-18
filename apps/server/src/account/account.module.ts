import { All, Controller, Inject, Module, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { clientAddress, sendJson } from '../common/http-response.js'
import { readBody } from '../reporting/reporting.module.js'
import {
  addToken,
  bearerToken,
  createAccount,
  editAccount,
  hashPassword,
  hashToken,
  newToken,
  normalizePassword,
  normalizeRecord,
  normalizeUsername,
  publicAccount,
  removeToken,
  tokenHashes,
  verifyPassword,
} from './account.js'
import type { AccountRecord } from './account.js'
import { AccountStore } from './account-store.js'

const accountDirectory = () => resolve(process.env.ACCOUNT_DIR || '.data/accounts')

const HOUR = 60 * 60_000
const LOGIN_WINDOW = 10 * 60_000
const LOGIN_LIMIT = 10
const REGISTER_LIMIT = 5

class AccountError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); this.name = 'AccountError' }
}

@Controller('api/account')
class AccountController {
  private readonly registrations = new Map<string, number[]>()
  private readonly loginFailures = new Map<string, number[]>()

  constructor(@Inject(AccountStore) private readonly store: AccountStore) {}

  @All('*')
  async handle(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname.replace(/^\/api\/account\/?/, '')
    const method = req.method ?? 'GET'
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      }).end()
      return
    }
    try {
      if (path === 'register' && method === 'POST') return await this.register(req, res)
      if (path === 'login' && method === 'POST') return await this.login(req, res)
      if (path === 'logout' && method === 'POST') return await this.logout(req, res)
      if (path === 'claim' && method === 'POST') return await this.claim(req, res)
      if (path === 'me' && method === 'GET') return await this.me(req, res)
      if (path === 'me' && method === 'PATCH') return await this.update(req, res)
      sendJson(res, 404, { error: 'not_found' })
    } catch (error) {
      if (error instanceof AccountError) { sendJson(res, error.status, { error: error.code }); return }
      if (error instanceof Error && error.name === 'AccountInputError') {
        sendJson(res, 400, { error: 'invalid', field: (error as { field?: string }).field })
        return
      }
      sendJson(res, 503, { error: 'account_unavailable' }, error)
    }
  }

  private rateLimitRegister(req: IncomingMessage) {
    const who = clientAddress(req)
    const now = Date.now()
    const recent = (this.registrations.get(who) || []).filter((at) => now - at < HOUR)
    if (recent.length >= REGISTER_LIMIT) throw new AccountError(429, 'too_many_accounts')
    recent.push(now)
    this.registrations.set(who, recent)
  }

  private loginKeys(req: IncomingMessage, username: string) {
    return [`ip:${clientAddress(req)}`, `user:${username}`]
  }

  private checkLoginLimit(keys: string[]) {
    const now = Date.now()
    for (const key of keys) {
      const recent = (this.loginFailures.get(key) || []).filter((at) => now - at < LOGIN_WINDOW)
      if (recent.length >= LOGIN_LIMIT) throw new AccountError(429, 'too_many_attempts')
    }
  }

  private noteLoginFailure(keys: string[]) {
    const now = Date.now()
    for (const key of keys) {
      const recent = (this.loginFailures.get(key) || []).filter((at) => now - at < LOGIN_WINDOW)
      recent.push(now)
      this.loginFailures.set(key, recent)
    }
  }

  private async register(req: IncomingMessage, res: ServerResponse) {
    this.rateLimitRegister(req)
    const body = await readBody(req, { limit: 8 * 1024 })
    if (!body || typeof body !== 'object') throw new AccountError(400, 'invalid_body')
    const input = body as Record<string, unknown>
    const username = normalizeUsername(input.username)
    normalizePassword(input.password)
    const taken = (await this.store.list()).some((record) => record.username === username)
    if (taken) throw new AccountError(409, 'username_taken')
    // Passwords are hashed before the write so the store's serialized change stays synchronous.
    const { account, token, record } = await createAccount(input)
    await this.store.mutate((records) => {
      if (records.some((item) => item.username === record.username)) throw new AccountError(409, 'username_taken')
      records.push(record)
    })
    sendJson(res, 201, { user: account, token })
  }

  private async login(req: IncomingMessage, res: ServerResponse) {
    const body = await readBody(req, { limit: 8 * 1024 })
    if (!body || typeof body !== 'object') throw new AccountError(400, 'invalid_body')
    const input = body as Record<string, unknown>
    let username = ''
    try { username = normalizeUsername(input.username) } catch { /* answered as bad credentials below */ }
    const password = typeof input.password === 'string' ? input.password : ''
    const keys = this.loginKeys(req, username || 'unknown')
    this.checkLoginLimit(keys)
    const record = username ? (await this.store.list()).find((item) => item.username === username) : undefined
    const ok = record ? await verifyPassword(password, record.password) : false
    if (!record || !ok) {
      this.noteLoginFailure(keys)
      throw new AccountError(401, 'bad_credentials')
    }
    for (const key of keys) this.loginFailures.delete(key)
    const token = newToken()
    const updated = await this.store.mutate((records) => {
      const at = records.findIndex((item) => item.id === record.id)
      if (at < 0) throw new AccountError(401, 'bad_credentials')
      records[at] = { ...records[at], token_hashes: addToken(records[at], token) }
      return records[at]
    })
    sendJson(res, 200, { user: publicAccount(updated), token })
  }

  private async logout(req: IncomingMessage, res: ServerResponse) {
    const record = await this.authenticate(req)
    const token = bearerToken(req.headers.authorization)
    await this.store.mutate((records) => {
      const at = records.findIndex((item) => item.id === record.id)
      if (at < 0) return
      const next = { ...records[at], token_hashes: removeToken(records[at], token ?? '') }
      delete next.token_hash
      records[at] = next
    })
    sendJson(res, 200, { ok: true })
  }

  /** Turns a device account from before usernames existed into a real account, keeping its current session. */
  private async claim(req: IncomingMessage, res: ServerResponse) {
    const record = await this.authenticate(req)
    if (record.username) throw new AccountError(409, 'already_registered')
    const body = await readBody(req, { limit: 8 * 1024 })
    if (!body || typeof body !== 'object') throw new AccountError(400, 'invalid_body')
    const input = body as Record<string, unknown>
    const username = normalizeUsername(input.username)
    const password = normalizePassword(input.password)
    const taken = (await this.store.list()).some((item) => item.username === username)
    if (taken) throw new AccountError(409, 'username_taken')
    const passwordHash = await hashPassword(password)
    const updated = await this.store.mutate((records) => {
      const at = records.findIndex((item) => item.id === record.id)
      if (at < 0) throw new AccountError(401, 'unknown_token')
      if (records[at].username) throw new AccountError(409, 'already_registered')
      if (records.some((item) => item.username === username && item.id !== record.id)) throw new AccountError(409, 'username_taken')
      records[at] = { ...records[at], username, password: passwordHash, updated_at: new Date().toISOString() }
      return records[at]
    })
    sendJson(res, 200, { user: publicAccount(updated) })
  }

  private async authenticate(req: IncomingMessage) {
    const token = bearerToken(req.headers.authorization)
    if (!token) throw new AccountError(401, 'missing_token')
    const hash = hashToken(token)
    const record = (await this.store.list()).find((item) => tokenHashes(item).includes(hash))
    if (!record) throw new AccountError(401, 'unknown_token')
    return record
  }

  private async me(req: IncomingMessage, res: ServerResponse) {
    const record = await this.authenticate(req)
    sendJson(res, 200, { user: publicAccount(record) })
  }

  private async update(req: IncomingMessage, res: ServerResponse) {
    const record = await this.authenticate(req)
    const body = await readBody(req, { limit: 8 * 1024 })
    if (!body || typeof body !== 'object') throw new AccountError(400, 'invalid_body')
    const next = editAccount(publicAccount(record), body as Record<string, unknown>)
    await this.store.mutate((records) => {
      const at = records.findIndex((item) => item.id === record.id)
      if (at < 0) throw new AccountError(401, 'unknown_token')
      records[at] = { ...records[at], ...next }
    })
    sendJson(res, 200, { user: next })
  }
}

@Module({
  controllers: [AccountController],
  providers: [{ provide: AccountStore, useFactory: () => new AccountStore(accountDirectory()) }],
})
export class AccountModule {}