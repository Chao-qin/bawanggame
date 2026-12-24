import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

type Parsed = Record<string, any>

describe('public /__lobby room directory', () => {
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
    const pending: string[] = []
    client.on('message', (data) => {
      const message = JSON.parse(data.toString())
      const waiter = waiters.shift()
      if (waiter) waiter(message)
      else messages.push(message)
    })
    client.on('open', () => { for (const payload of pending.splice(0)) client.send(payload) })
    return {
      client,
      message: () => messages.length ? Promise.resolve(messages.shift()!) : new Promise<Parsed>((resolve) => waiters.push(resolve)),
      send: (message: object) => {
        const payload = JSON.stringify(message)
        if (client.readyState === WebSocket.OPEN) client.send(payload)
        else pending.push(payload)
      },
    }
  }

  async function nextLobby(client: ReturnType<typeof socket>, predicate: (message: Parsed) => boolean = () => true) {
    for (;;) {
      const message = await client.message()
      if (message.t === 'lobby' && predicate(message)) return message
    }
  }

  afterEach(async () => {
    for (const client of clients.splice(0)) client.terminate()
    await app?.close()
    app = undefined
  })

  it('lists only public open shared-control rooms, updates live and never exposes secrets or addresses', async () => {
    const started = await startApp()
    app = started.instance

    // J2ME Bluetooth rooms remain an in-game data plane, never a lobby listing.
    const btHost = socket(started.base, '/__bt?mode=create&room=open-bt&name=Host')
    expect(await btHost.message()).toMatchObject({ t: 'hi' })
    await btHost.message()
    const near = socket(started.base, '/__bt?mode=near&name=Near')
    expect(await near.message()).toMatchObject({ t: 'hi' })

    // Private shared rooms are invisible to the public directory.
    const secretPlay = socket(started.base, '/__play?mode=create&name=SecretHost')
    secretPlay.send({ t: 'auth', pass: '9999', gameId: 'secret.swf' })
    const secretHi = await secretPlay.message()
    const secretCode = String(secretHi.room)
    await secretPlay.message()

    const lobby = socket(started.base, '/__lobby')
    const initial = await lobby.message()
    expect(initial).toMatchObject({ t: 'lobby', v: 1, rooms: [], counts: { rooms: 0, players: 0, stream: 0, openSeats: 0 } })
    const hiddenPayload = JSON.stringify(initial)
    expect(hiddenPayload).not.toContain('open-bt')
    expect(hiddenPayload).not.toContain(secretCode)
    expect(hiddenPayload).not.toContain('9999')
    expect(hiddenPayload).not.toContain('127.0.0.1')

    lobby.send({ t: 'ping' })
    expect(await lobby.message()).toMatchObject({ t: 'pong' })

    const streamHost = socket(started.base, '/__play?mode=create&name=StreamHost')
    streamHost.send({ t: 'auth', pass: '', gameId: 'demo.swf', gameName: '  Demo Game  ' })
    const streamHi = await streamHost.message()
    const code = String(streamHi.room)
    await streamHost.message()
    const streamed = await nextLobby(lobby, (message) => message.rooms.some((room: Parsed) => room.id === code))
    const streamRoom = streamed.rooms.find((room: Parsed) => room.id === code)
    expect(streamRoom).toMatchObject({
      mode: 'stream', id: code, count: 1, max: 4, pending: 0, game: 'demo.swf', gameName: 'Demo Game',
      players: [{ name: 'StreamHost', role: 'host' }],
    })
    expect(Number.isFinite(streamRoom.createdAt)).toBe(true)
    expect(streamed.counts).toMatchObject({ rooms: 1, players: 1, stream: 1, openSeats: 3 })
    expect(JSON.stringify(streamed)).not.toContain('pass')
    expect(JSON.stringify(streamed)).not.toContain('__bt')

    const streamGuest = socket(started.base, `/__play?mode=join&room=${code}&name=StreamGuest`)
    streamGuest.send({ t: 'auth', pass: '' })
    expect(await streamGuest.message()).toMatchObject({ t: 'wait' })
    const request = await streamHost.message()
    const pending = await nextLobby(lobby, (message) => message.rooms.find((room: Parsed) => room.id === code)?.pending === 1)
    expect(pending.rooms.find((room: Parsed) => room.id === code).count).toBe(1)

    streamHost.send({ t: 'approve', id: request.id })
    await streamGuest.message()
    await streamHost.message()
    await streamGuest.message()
    const approved = await nextLobby(lobby, (message) => message.rooms.find((room: Parsed) => room.id === code)?.count === 2)
    expect(approved.rooms.find((room: Parsed) => room.id === code)).toMatchObject({
      count: 2, pending: 0,
      players: [{ name: 'StreamHost', role: 'host' }, { name: 'StreamGuest', role: 'guest' }],
    })

    streamHost.client.close()
    await once(streamHost.client, 'close')
    const closed = await nextLobby(lobby, (message) => !message.rooms.some((room: Parsed) => room.id === code))
    expect(closed.rooms).toEqual([])
    expect(closed.counts).toEqual({ rooms: 0, players: 0, stream: 0, openSeats: 0 })
  })

  it('hides a full room while keeping other public rooms listed', async () => {
    const started = await startApp()
    app = started.instance
    const lobby = socket(started.base, '/__lobby')
    await lobby.message()

    const openHost = socket(started.base, '/__play?mode=create&name=OpenHost')
    openHost.send({ t: 'auth', pass: '', gameId: 'open.swf', gameName: 'Open Game' })
    const openHi = await openHost.message()
    const openCode = String(openHi.room)
    await openHost.message()

    const fullHost = socket(started.base, '/__play?mode=create&name=FullHost')
    fullHost.send({ t: 'auth', pass: '', gameId: 'full.swf' })
    const fullHi = await fullHost.message()
    const fullCode = String(fullHi.room)
    await fullHost.message()
    await nextLobby(lobby, (message) => message.rooms.length === 2)

    for (let index = 0; index < 3; index += 1) {
      const guest = socket(started.base, `/__play?mode=join&room=${fullCode}&name=Guest${index}`)
      guest.send({ t: 'auth', pass: '' })
      expect(await guest.message()).toMatchObject({ t: 'wait' })
      const request = await fullHost.message()
      fullHost.send({ t: 'approve', id: request.id })
      await guest.message()
      await fullHost.message()
      await guest.message()
    }
    const full = await nextLobby(lobby, (message) => !message.rooms.some((room: Parsed) => room.id === fullCode))
    expect(full.rooms.map((room: Parsed) => room.id)).toEqual([openCode])
    expect(full.rooms[0]).toMatchObject({ gameName: 'Open Game', count: 1, max: 4 })
    expect(full.counts).toEqual({ rooms: 1, players: 1, stream: 1, openSeats: 3 })
    expect(JSON.stringify(full)).not.toContain(fullCode)
  })

  it('closes malformed lobby traffic without affecting the directory', async () => {
    const started = await startApp()
    app = started.instance
    const lobby = socket(started.base, '/__lobby')
    await lobby.message()
    lobby.send({ t: 'ping' })
    expect(await lobby.message()).toMatchObject({ t: 'pong' })
    const broken = socket(started.base, '/__lobby')
    await broken.message()
    broken.client.send('not-json')
    await once(broken.client, 'close')
    const healthy = socket(started.base, '/__lobby')
    expect(await healthy.message()).toMatchObject({ t: 'lobby', rooms: [] })
  })
})
