import type { IncomingMessage } from 'node:http'
import { describe, expect, it } from 'vitest'
import { clientAddress } from '../src/common/http-response.js'

const request = (remoteAddress: string | undefined, realIp?: string | string[]) =>
  ({ socket: { remoteAddress }, headers: realIp === undefined ? {} : { 'x-real-ip': realIp } }) as unknown as IncomingMessage

describe('clientAddress', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('takes X-Real-IP from the loopback peer %s (nginx)', peer => {
    expect(clientAddress(request(peer, ' 203.0.113.7 '))).toBe('203.0.113.7')
  })

  it('ignores X-Real-IP from any other peer', () => {
    expect(clientAddress(request('198.51.100.9', '203.0.113.7'))).toBe('198.51.100.9')
  })

  it('uses the peer when nginx is not in front or the header is unusable', () => {
    expect(clientAddress(request('127.0.0.1'))).toBe('127.0.0.1')
    expect(clientAddress(request('127.0.0.1', '  '))).toBe('127.0.0.1')
    expect(clientAddress(request('127.0.0.1', ['a', 'b']))).toBe('127.0.0.1')
    expect(clientAddress(request(undefined))).toBe('unknown')
  })
})
