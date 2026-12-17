import { All, Controller, Module, Res } from '@nestjs/common'
import { createHmac } from 'node:crypto'
import type { ServerResponse } from 'node:http'

const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }]
const DEFAULT_TURN_TTL = 600

function turnUrls(value: string) {
  const list = value.split(',').map((url) => url.trim()).filter(Boolean)
  return list.length > 1 ? list : value.trim()
}

/**
 * `ICE_SERVERS` is the full JSON list (including static STUN). `TURN_URL` + `TURN_SECRET` is the short form for a
 * coturn deployment: the secret signs short-lived credentials, so `/__ice` never hands out the long-lived password.
 * `TURN_URL` + `TURN_USERNAME`/`TURN_CREDENTIAL` keeps working for older single-server setups.
 */
export function iceServersFromEnv(env: NodeJS.ProcessEnv = process.env, now = Date.now()) {
  const raw = (env.ICE_SERVERS ?? '').trim()
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const list = parsed.filter((item) => item && (typeof item.urls === 'string' || Array.isArray(item.urls)))
        if (list.length) return list
      }
    } catch { /* fall through to TURN_* or the default */ }
  }
  const turn = (env.TURN_URL ?? '').trim()
  if (turn) {
    const server: Record<string, unknown> = { urls: turnUrls(turn) }
    const secret = (env.TURN_SECRET ?? '').trim()
    if (secret) {
      const configured = Number(env.TURN_TTL_SECONDS)
      const ttl = Number.isFinite(configured) && configured >= 60 ? Math.min(configured, 24 * 60 * 60) : DEFAULT_TURN_TTL
      // RFC 5766 REST API: coturn's `use-auth-secret` accepts a username whose prefix is the expiry timestamp and a
      // credential that is HMAC-SHA1(secret, username), base64 encoded. A leaked credential stops working after ttl.
      const username = String(Math.floor(now / 1000) + ttl)
      server.username = username
      server.credential = createHmac('sha1', secret).update(username).digest('base64')
    } else {
      if (env.TURN_USERNAME) server.username = env.TURN_USERNAME
      if (env.TURN_CREDENTIAL) server.credential = env.TURN_CREDENTIAL
    }
    // Keep a STUN server alongside TURN: host/srflx candidates still connect peer-to-peer when coturn is down,
    // instead of leaving ICE stuck in checking.
    return [DEFAULT_ICE[0], server]
  }
  return DEFAULT_ICE
}

@Controller()
class IceController {
  @All('__ice')
  ice(@Res() res: ServerResponse) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' })
    res.end(JSON.stringify({ iceServers: iceServersFromEnv() }))
  }
}

@Module({ controllers: [IceController] })
export class IceModule {}