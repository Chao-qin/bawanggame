import { describe, expect, it } from 'vitest'
import { iceServersFromEnv } from '../src/realtime/ice.module.js'

describe('WebRTC ICE configuration', () => {
  it('uses a public STUN default', () => {
    expect(iceServersFromEnv({} as NodeJS.ProcessEnv)).toEqual([{ urls: 'stun:stun.l.google.com:19302' }])
  })

  it('accepts a JSON server list and TURN shorthand', () => {
    expect(iceServersFromEnv({ ICE_SERVERS: '[{"urls":"turn:turn.example.com","username":"u","credential":"p"}]' } as NodeJS.ProcessEnv))
      .toEqual([{ urls: 'turn:turn.example.com', username: 'u', credential: 'p' }])
    expect(iceServersFromEnv({ TURN_URL: 'turns:turn.example.com:5349', TURN_USERNAME: 'user', TURN_CREDENTIAL: 'pass' } as NodeJS.ProcessEnv))
      .toEqual([{ urls: 'turns:turn.example.com:5349', username: 'user', credential: 'pass' }])
  })

  it('falls back when the JSON is malformed', () => {
    expect(iceServersFromEnv({ ICE_SERVERS: 'not json' } as NodeJS.ProcessEnv)).toEqual([{ urls: 'stun:stun.l.google.com:19302' }])
  })
})
