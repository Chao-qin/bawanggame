import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { iceServersFromEnv } from '../src/realtime/ice.module.js'

describe('WebRTC ICE configuration', () => {
  it('uses a public STUN default', () => {
    expect(iceServersFromEnv({} as NodeJS.ProcessEnv)).toEqual([{ urls: 'stun:stun.l.google.com:19302' }])
  })

  it('accepts a JSON server list and static TURN shorthand', () => {
    expect(iceServersFromEnv({ ICE_SERVERS: '[{"urls":"turn:turn.example.com","username":"u","credential":"p"}]' } as NodeJS.ProcessEnv))
      .toEqual([{ urls: 'turn:turn.example.com', username: 'u', credential: 'p' }])
    expect(iceServersFromEnv({ TURN_URL: 'turns:turn.example.com:5349', TURN_USERNAME: 'user', TURN_CREDENTIAL: 'pass' } as NodeJS.ProcessEnv))
      .toEqual([{ urls: 'turns:turn.example.com:5349', username: 'user', credential: 'pass' }])
    expect(iceServersFromEnv({ TURN_URL: 'turn:a.example.com,turn:b.example.com?transport=tcp', TURN_SECRET: 's' } as NodeJS.ProcessEnv, 0)[0].urls)
      .toEqual(['turn:a.example.com', 'turn:b.example.com?transport=tcp'])
  })

  it('signs short-lived TURN credentials instead of exposing the secret', () => {
    const now = 1_700_000_000_000
    const [server] = iceServersFromEnv({ TURN_URL: 'turn:turn.example.com', TURN_SECRET: 'top-secret', TURN_TTL_SECONDS: '900' } as NodeJS.ProcessEnv, now)
    const expiry = Math.floor(now / 1000) + 900
    expect(server).toEqual({
      urls: 'turn:turn.example.com',
      username: String(expiry),
      credential: createHmac('sha1', 'top-secret').update(String(expiry)).digest('base64'),
    })
    expect(JSON.stringify(server)).not.toContain('top-secret')
  })

  it('clamps the TTL and falls back when the JSON is malformed', () => {
    const [server] = iceServersFromEnv({ TURN_URL: 'turn:turn.example.com', TURN_SECRET: 's', TURN_TTL_SECONDS: '5' } as NodeJS.ProcessEnv, 0)
    expect(Number(server.username)).toBe(600)
    expect(iceServersFromEnv({ ICE_SERVERS: 'not json' } as NodeJS.ProcessEnv)).toEqual([{ urls: 'stun:stun.l.google.com:19302' }])
  })
})