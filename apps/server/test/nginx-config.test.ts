import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const config = readFileSync(new URL('../../../nginx.conf', import.meta.url), 'utf8')
const start = readFileSync(new URL('../../../start.sh', import.meta.url), 'utf8')
const dockerfile = readFileSync(new URL('../../../Dockerfile', import.meta.url), 'utf8')
const generic = config.indexOf('location ~ ^/(?:collect|api|s|__[a-z0-9]+)(?:/|$)')

describe('nginx long-lived socket routes', () => {
  it('captures socket routes before the generic dynamic /__* regex', () => {
    expect(generic).toBeGreaterThan(-1)
    for (const pattern of ['location ~ ^/__(?:proxy|bt)$', 'location ~ ^/__(?:play|lobby)$']) {
      const index = config.indexOf(pattern)
      expect(index, pattern).toBeGreaterThan(-1)
      expect(index, pattern).toBeLessThan(generic)
    }
  })

  it('keeps Bluetooth and proxy sockets on the Node app with long timeouts', () => {
    const sockets = config.indexOf('location ~ ^/__(?:proxy|bt)$')
    const block = config.slice(sockets, config.indexOf('}', sockets) + 1)
    expect(block).toContain('proxy_pass http://app;')
    expect(block).toContain('proxy_read_timeout 3600s;')
    expect(block).toContain('proxy_send_timeout 3600s;')
    expect(block).not.toContain('play|lobby')
  })

  it('routes shared control and lobby sockets to the Go relay upstream with long timeouts', () => {
    const sockets = config.indexOf('location ~ ^/__(?:play|lobby)$')
    const block = config.slice(sockets, config.indexOf('}', sockets) + 1)
    expect(block).toContain('proxy_pass http://relay;')
    expect(block).toContain('proxy_read_timeout 3600s;')
    expect(block).toContain('proxy_send_timeout 3600s;')
    expect(config).toMatch(/upstream relay \{\s*server 127\.0\.0\.1:__RELAY_PORT__;\s*keepalive 32;\s*\}/)
  })

  it('builds the Go relay in Docker and starts it on loopback behind nginx', () => {
    expect(dockerfile).toMatch(/FROM golang:[^\s]+ AS relay-build/)
    expect(dockerfile).toContain('COPY apps/relay/ ./')
    expect(dockerfile).toContain('COPY --from=relay-build /relay-bin /app/relay')
    expect(start).toContain('relay_port=${RELAY_PORT:-3001}')
    expect(start).toContain('export RELAY_HOST=127.0.0.1 RELAY_PORT=$relay_port')
    expect(start).toContain('./relay &')
    expect(start).toContain('trap cleanup_relay EXIT')
    expect(start).toContain('s/__RELAY_PORT__/$relay_port/')
  })
})
