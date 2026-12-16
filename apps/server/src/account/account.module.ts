import { All, Controller, Inject, Module, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { clientAddress, sendJson } from '../common/http-response.js'
import { readBody } from '../reporting/reporting.module.js'
import { bearerToken, editAccount, hashToken, publicAccount } from './account.js'
import type { AccountRecord } from './account.js'
import { createAccount } from './account.js'
import { AccountStore } from './account-store.js'

const accountDirectory = () => resolve(process.env.ACCOUNT_DIR || '.data/accounts')

class AccountError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); this.name = 'AccountError' }
}

@Controller('api/account')
class AccountController {
  private readonly registrations = new Map<string, number[]>()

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

  private rateLimit(req: IncomingMessage) {
    const who = clientAddress(req)
    const now = Date.now()
    const recent = (this.registrations.get(who) || []).filter((at) => now - at < 60 * 60_000)
    if (recent.length >= 5) throw new AccountError(429, 'too_many_accounts')
    recent.push(now)
    this.registrations.set(who, recent)
  }

  private async register(req: IncomingMessage, res: ServerResponse) {
    this.rateLimit(req)
    const body = await readBody(req, { limit: 8 * 1024 })
    if (!body || typeof body !== 'object') throw new AccountError(400, 'invalid_body')
    const { account, token, record } = createAccount(body as Record<string, unknown>)
    await this.store.mutate((records) => { records.push(record) })
    sendJson(res, 201, { user: account, token })
  }

  private async authenticate(req: IncomingMessage) {
    const token = bearerToken(req.headers.authorization)
    if (!token) throw new AccountError(401, 'missing_token')
    const hash = hashToken(token)
    const record = (await this.store.list()).find((item) => item.token_hash === hash)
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