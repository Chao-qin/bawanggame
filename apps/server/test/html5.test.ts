import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

describe('HTML5 catalogue and sandbox assets', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined

  async function startApp() {
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    const address = app.getHttpServer().address()
    if (!address || typeof address === 'string') throw new Error('expected a TCP listener')
    return `http://127.0.0.1:${address.port}`
  }

  afterEach(async () => {
    await app?.close()
    app = undefined
  })

  it('lists the bundled demo with its manifest and serves it under /html5-games', async () => {
    const base = await startApp()
    const list = await (await fetch(`${base}/__html5`)).json()
    expect(list).toContainEqual(expect.objectContaining({
      file: 'demo/index.html',
      name: '像素计数器',
      orientation: 'any',
      icon: '/html5-games/demo/icon.svg',
    }))
    const page = await fetch(`${base}/html5-games/demo/index.html`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('/html5/bridge.js')
    const csp = page.headers.get('content-security-policy') || ''
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain('/html5-games/')
    expect(csp).toContain('/html5/bridge.js')
    expect(page.headers.get('x-content-type-options')).toBe('nosniff')
    expect(page.headers.get('referrer-policy')).toBe('no-referrer')
    const bridge = await fetch(`${base}/html5/bridge.js`)
    expect(bridge.status).toBe(200)
    expect(await bridge.text()).toContain('XiaochaoHTML5')
    expect(bridge.headers.get('content-security-policy')).toContain("default-src 'none'")
    const icon = await fetch(`${base}/html5-games/demo/icon.svg`)
    expect(icon.status).toBe(200)
  })

  it('does not serve files outside the HTML5 catalogue', async () => {
    const base = await startApp()
    expect((await fetch(`${base}/html5-games/../manifest.json`)).status).toBe(404)
    expect((await fetch(`${base}/html5-games/demo/../../manifest.json`)).status).toBe(404)
  })
})