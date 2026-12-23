import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const config = readFileSync(new URL('../../../nginx.conf', import.meta.url), 'utf8')

describe('nginx long-lived socket routes', () => {
  it('places the socket timeout location before the generic dynamic /__* regex', () => {
    const generic = config.indexOf('location ~ ^/(?:collect|api|s|__[a-z0-9]+)(?:/|$)')
    const sockets = config.indexOf('location ~ ^/__(?:proxy|bt|play|lobby)$')
    expect(generic).toBeGreaterThan(-1)
    expect(sockets).toBeGreaterThan(-1)
    expect(sockets).toBeLessThan(generic)
    const block = config.slice(sockets, config.indexOf('}', sockets) + 1)
    expect(block).toContain('proxy_pass http://app;')
    expect(block).toContain('proxy_read_timeout 3600s;')
    expect(block).toContain('proxy_send_timeout 3600s;')
  })
})
