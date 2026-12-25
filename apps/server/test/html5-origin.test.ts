import { once } from 'node:events'
import { createHtml5Server } from '../src/html5/html5-server.js'
import { afterEach, describe, expect, it } from 'vitest'

describe('the separate HTML5 games origin', () => {
  let server: ReturnType<typeof createHtml5Server> | undefined

  async function start() {
    server = createHtml5Server()
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('expected a TCP listener')
    return `http://127.0.0.1:${address.port}`
  }

  afterEach(async () => {
    if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = undefined
  })

  it('serves games and the bridge with a restrictive CSP', async () => {
    const base = await start()
    const page = await fetch(`${base}/html5-games/demo/index.html`)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self' 'unsafe-inline'")
    expect(page.headers.get('content-security-policy')).toContain("connect-src 'self'")
    expect(page.headers.get('x-content-type-options')).toBe('nosniff')
    expect(page.headers.get('referrer-policy')).toBe('no-referrer')
    expect(page.headers.get('cross-origin-resource-policy')).toBe('cross-origin')
    expect(await page.text()).toContain('/html5/bridge.js')

    const bridge = await fetch(`${base}/html5/bridge.js`)
    expect(bridge.status).toBe(200)
    expect(bridge.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(await bridge.text()).toContain('XiaochaoHTML5')
  })

  it('does not serve app files or escape the catalogue', async () => {
    const base = await start()
    expect((await fetch(`${base}/`)).status).toBe(404)
    expect((await fetch(`${base}/__html5`)).status).toBe(404)
    expect((await fetch(`${base}/html5-games/../catalog.json`)).status).toBe(404)
    expect((await fetch(`${base}/html5-games/demo/../../catalog.json`)).status).toBe(404)
  })
})