import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

describe('J2ME /__bt lobby failures', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined
  const clients: WebSocket[] = []

  async function startApp() {
    const instance = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await instance.listen(0, '127.0.0.1')
    const address = instance.getHttpServer().address()
    if (!address || typeof address === 'string') throw new Error('expected a TCP listener')
    return { instance, base: `http://127.0.0.1:${address.port}` }
  }

  function socket(base: string, path: string) {
    const client = new WebSocket(`${base.replace('http:', 'ws:')}${path}`)
    clients.push(client)
    const messages: Array<Record<string, any>> = []
    const waiters: Array<(message: Record<string, any>) => void> = []
    client.on('message', (data) => {
      const message = JSON.parse(data.toString())
      const waiter = waiters.shift()
      if (waiter) waiter(message)
      else messages.push(message)
    })
    return {
      client,
      message: () => messages.length ? Promise.resolve(messages.shift()!) : new Promise<Record<string, any>>((resolve) => waiters.push(resolve)),
    }
  }

  afterEach(async () => {
    for (const client of clients.splice(0)) client.terminate()
    await app?.close()
    app = undefined
  })

  it('tells the client why a room cannot be joined instead of closing silently', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__bt?mode=create&room=audit-room&pass=1234&name=Host')
    expect(await host.message()).toMatchObject({ t: 'hi' })

    const duplicate = socket(started.base, '/__bt?mode=create&room=audit-room&pass=1234&name=Again')
    expect(await duplicate.message()).toEqual({ t: 'err', msg: 'taken' })
    await once(duplicate.client, 'close')

    const wrong = socket(started.base, '/__bt?mode=join&room=audit-room&pass=9999&name=Wrong')
    expect(await wrong.message()).toEqual({ t: 'err', msg: 'badpass' })
    await once(wrong.client, 'close')
  })

  it('reports a missing room', async () => {
    const started = await startApp()
    app = started.instance
    const missing = socket(started.base, '/__bt?mode=join&room=nowhere&name=Lost')
    expect(await missing.message()).toEqual({ t: 'err', msg: 'notfound' })
    await once(missing.client, 'close')
  })

  it('no longer handles /__play or /__lobby upgrades (served by the Go relay)', async () => {
    const started = await startApp()
    app = started.instance
    for (const path of ['/__play?mode=create&name=Host', '/__lobby']) {
      const rejected = socket(started.base, path)
      const error = new Promise<Error>(resolve => rejected.client.once('error', resolve))
      const closed = new Promise<void>(resolve => rejected.client.once('close', () => resolve()))
      expect(await error).toBeInstanceOf(Error)
      await closed
    }
  })
})
