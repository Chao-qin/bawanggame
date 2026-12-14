import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

describe('libretro catalogue', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined

  async function start() {
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    const address = app.getHttpServer().address()
    if (!address || typeof address === 'string') throw new Error('expected a TCP listener')
    return `http://127.0.0.1:${address.port}`
  }

  afterEach(async () => { await app?.close(); app = undefined })

  it('lists the test ROM and serves it under /libretro-games', async () => {
    const base = await start()
    const list = await (await fetch(`${base}/__libretro`)).json()
    expect(list).toContainEqual(expect.objectContaining({ file: 'input-save-demo.nes', system: 'nes' }))
    const rom = await fetch(`${base}/libretro-games/input-save-demo.nes`)
    expect(rom.status).toBe(200)
    expect(Buffer.from(await rom.arrayBuffer()).subarray(0, 4).toString('hex')).toBe('4e45531a')
  })

  it('does not escape the libretro folder', async () => {
    const base = await start()
    expect((await fetch(`${base}/libretro-games/../catalog.json`)).status).toBe(404)
  })
})
