import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

export const SESSION_COOKIE = 'xiaochao_admin'
const SESSION_SECONDS = 12 * 60 * 60
const COOKIE_ATTRIBUTES = 'HttpOnly; Secure; SameSite=Strict; Path=/api/admin'
const FAILURE_LIMIT = 5
const FAILURE_WINDOW = 60_000
const LOCKOUT = 60_000

const digest = (text: string) => createHash('sha256').update(text).digest()

/**
 * The single admin password and the sessions it signs. Sessions are stateless (expiry + HMAC), keyed by the password,
 * so they survive restarts and all end when the password changes.
 */
export class AdminAuth {
  private readonly key?: Buffer
  private readonly failures = new Map<string, { times: number[]; lockedUntil: number }>()

  constructor(private readonly password = process.env.ADMIN_PASSWORD || undefined) {
    if (password) this.key = createHmac('sha256', password).update('xiaochao_admin session v1').digest()
  }

  get enabled() { return Boolean(this.password) }

  /** Constant-time: both sides are hashed to the same length first. */
  passwordMatches(candidate: string) {
    return Boolean(this.password) && timingSafeEqual(digest(candidate), digest(this.password!))
  }

  private sign(expires: number) {
    return createHmac('sha256', this.key!).update(String(expires)).digest('base64url')
  }

  sessionCookie(now = Date.now()) {
    const expires = now + SESSION_SECONDS * 1000
    return `${SESSION_COOKIE}=${expires}.${this.sign(expires)}; ${COOKIE_ATTRIBUTES}; Max-Age=${SESSION_SECONDS}`
  }

  clearedCookie() { return `${SESSION_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0` }

  authenticated(req: IncomingMessage, now = Date.now()) {
    if (!this.key) return false
    const value = (req.headers.cookie ?? '').split(';').map(part => part.trim())
      .find(part => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1)
    const [expiresText, signature, ...rest] = (value ?? '').split('.')
    const expires = Number(expiresText)
    if (rest.length || !signature || !Number.isSafeInteger(expires) || expires <= now) return false
    const expected = Buffer.from(this.sign(expires))
    const actual = Buffer.from(signature)
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }

  /** Seconds left while `client` is locked out after too many failed logins, otherwise 0. */
  lockedFor(client: string, now = Date.now()) {
    const lockedUntil = this.failures.get(client)?.lockedUntil ?? 0
    return lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0
  }

  recordFailure(client: string, now = Date.now()) {
    // Drop clients with nothing recent so a stream of distinct addresses cannot grow the map without bound.
    for (const [key, entry] of this.failures) {
      if (entry.lockedUntil <= now && entry.times.every(time => now - time >= FAILURE_WINDOW)) this.failures.delete(key)
    }
    const entry = this.failures.get(client) ?? { times: [], lockedUntil: 0 }
    entry.times = [...entry.times.filter(time => now - time < FAILURE_WINDOW), now]
    if (entry.times.length >= FAILURE_LIMIT) { entry.times = []; entry.lockedUntil = now + LOCKOUT }
    this.failures.set(client, entry)
  }

  recordSuccess(client: string) { this.failures.delete(client) }
}
