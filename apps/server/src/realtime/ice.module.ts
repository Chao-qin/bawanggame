import { All, Controller, Module, Res } from '@nestjs/common'
import type { ServerResponse } from 'node:http'

const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }]

/** `ICE_SERVERS` is the full JSON list; `TURN_URL` (+ username/credential) is the short form for one TURN server. */
export function iceServersFromEnv(env: NodeJS.ProcessEnv = process.env) {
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
    const server: Record<string, unknown> = { urls: turn }
    if (env.TURN_USERNAME) server.username = env.TURN_USERNAME
    if (env.TURN_CREDENTIAL) server.credential = env.TURN_CREDENTIAL
    return [server]
  }
  return DEFAULT_ICE
}

@Controller()
class IceController {
  @All('__ice')
  ice(@Res() res: ServerResponse) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' })
    res.end(JSON.stringify({ iceServers: iceServersFromEnv() }))
  }
}

@Module({ controllers: [IceController] })
export class IceModule {}