import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

type Parsed = Record<string, any>

describe('Flash /__play shared-control rooms', () => {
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
    const messages: Parsed[] = []
    const waiters: Array<(message: Parsed) => void> = []
    client.on('message', data => {
      const message = JSON.parse(data.toString())
      const waiter = waiters.shift()
      if (waiter) waiter(message)
      else messages.push(message)
    })
    const pending: string[] = []
    client.on('open', () => { for (const payload of pending.splice(0)) client.send(payload) })
    return {
      client,
      message: () => messages.length ? Promise.resolve(messages.shift()!) : new Promise<Parsed>(resolve => waiters.push(resolve)),
      send: (message: object) => {
        const payload = JSON.stringify(message)
        if (client.readyState === WebSocket.OPEN) client.send(payload)
        else pending.push(payload)
      },
    }
  }

  afterEach(async () => {
    for (const client of clients.splice(0)) client.terminate()
    await app?.close()
    app = undefined
  })

  it('creates a room, approves a guest and lets the host kick it', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '1234', gameId: 'game-1' })
    const hi = await host.message()
    expect(hi).toMatchObject({ t: 'hi', role: 'host', gameId: 'game-1' })
    const code = String(hi.room)
    expect(code).toMatch(/^[a-z0-9]{6}$/)
    expect(await host.message()).toMatchObject({ t: 'peers', n: 1 })

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Guest`)
    guest.send({ t: 'auth', pass: '1234' })
    expect(await guest.message()).toMatchObject({ t: 'wait' })
    const request = await host.message()
    expect(request).toMatchObject({ t: 'joinreq', name: 'Guest' })

    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    expect(guestHi).toMatchObject({ t: 'hi', role: 'guest', room: code })
    expect(await host.message()).toMatchObject({ t: 'peers', n: 2 })
    expect(await guest.message()).toMatchObject({ t: 'peers', n: 2 })
    const guestId = String(guestHi.id)

    host.send({ t: 'kick', id: guestId })
    expect(await guest.message()).toEqual({ t: 'err', msg: 'kicked' })
    await once(guest.client, 'close')
    expect(await host.message()).toMatchObject({ t: 'peers', n: 1 })
    expect(host.client.readyState).toBe(WebSocket.OPEN)
  })

  it('relays WebRTC signaling in both directions after approval', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '' })
    const hostHi = await host.message()
    const code = String(hostHi.room)
    await host.message()

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Guest`)
    guest.send({ t: 'auth', pass: '' })
    await guest.message()
    const request = await host.message()
    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    await host.message()
    await guest.message()

    guest.send({ t: 'sig', to: '', payload: { type: 'answer', sdp: 'guest-answer' } })
    expect(await host.message()).toEqual({ t: 'sig', from: guestHi.id, payload: { type: 'answer', sdp: 'guest-answer' } })

    host.send({ t: 'sig', to: guestHi.id, payload: { type: 'offer', sdp: 'host-offer' } })
    expect(await guest.message()).toEqual({ t: 'sig', from: hostHi.id, payload: { type: 'offer', sdp: 'host-offer' } })
  })

  it('rejects a wrong password and closes the room with its host', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '1234' })
    const code = String((await host.message()).room)
    await host.message()

    const wrong = socket(started.base, `/__play?mode=join&room=${code}&name=Wrong`)
    wrong.send({ t: 'auth', pass: '0000' })
    expect(await wrong.message()).toEqual({ t: 'err', msg: 'join' })
    await once(wrong.client, 'close')

    const late = socket(started.base, `/__play?mode=join&room=${code}&name=Late`)
    late.send({ t: 'auth', pass: '1234' })
    expect(await late.message()).toMatchObject({ t: 'wait' })
    host.client.close()
    await once(host.client, 'close')
    expect(await late.message()).toEqual({ t: 'err', msg: 'closed' })
    await once(late.client, 'close')
  })

  it('removes an approved guest from the room when its socket closes', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '' })
    const code = String((await host.message()).room)
    await host.message()

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Guest`)
    guest.send({ t: 'auth', pass: '' })
    await guest.message()
    const request = await host.message()
    host.send({ t: 'approve', id: request.id })
    await guest.message()
    expect(await host.message()).toMatchObject({ t: 'peers', n: 2 })

    const closed = once(guest.client, 'close')
    guest.client.close()
    await closed
    expect(await host.message()).toMatchObject({ t: 'peers', n: 1 })
  })

  it('closes sockets that do not authenticate first', async () => {
    const started = await startApp()
    app = started.instance
    const client = socket(started.base, '/__play?mode=create&name=Host')
    const closed = once(client.client, 'close')
    client.send({ t: 'peers', n: 0 })
    await closed
    expect((await fetch(`${started.base}/__52java/open`)).status).toBe(200)
  })
})