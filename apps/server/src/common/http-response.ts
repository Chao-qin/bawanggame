import { Logger } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'

const logger = new Logger('Http')

export function requestUrl(req: IncomingMessage) {
  // Callers only read pathname/searchParams, so the base never has to be the request's own host. A malformed Host
  // (nginx 1.22 forwards a non-numeric port it stripped for matching) must not turn every route into a 500.
  try {
    return new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  } catch {
    try {
      return new URL(req.url ?? '/', 'http://localhost')
    } catch {
      return new URL('/', 'http://localhost')
    }
  }
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// Whether proxy headers may be believed. In the Docker image nginx sits in front on loopback; a client that reaches Node
// directly must not be able to choose its own address or scheme.
export function isLoopbackPeer(req: IncomingMessage) {
  return LOOPBACK.has(req.socket.remoteAddress ?? 'unknown')
}

// The address of the browser. In the Docker image nginx sits in front on loopback and passes it in X-Real-IP; the header
// is believed only from a loopback peer, so a client that reaches Node directly cannot choose its own address.
export function clientAddress(req: IncomingMessage) {
  const peer = req.socket.remoteAddress ?? 'unknown'
  const forwarded = req.headers['x-real-ip']
  return isLoopbackPeer(req) && typeof forwarded === 'string' && forwarded.trim() ? forwarded.trim() : peer
}

export function sendJson(res: ServerResponse, status: number, value: unknown, cause?: unknown) {
  if (status >= 500) logger.error(cause ?? value)
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  })
  res.end(JSON.stringify(value))
}
