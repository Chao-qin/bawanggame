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

  it('lists only public open rooms, updates live and never exposes secrets or addresses', async () => {
    const started = await startApp()
    app = started.instance

    // Private, full and same-network rooms are invisible to the public directory.
    const secretBt = socket(started.base, '/__bt?mode=create&room=secret-bt&pass=1234&name=Secret')
    expect(await secretBt.message()).toMatchObject({ t: 'hi' })
    const near = socket(started.base, '/__bt?mode=near&name=Near')
    expect(await near.message()).toMatchObject({ t: 'hi' })
    const secretPlay = socket(started.base, '/__play?mode=create&name=SecretHost')
    secretPlay.send({ t: 'auth', pass: '9999', gameId: 'secret.swf' })
    const secretHi = await secretPlay.message()
    const secretCode = String(secretHi.room)
    await secretPlay.message()

    const lobby = socket(started.base, '/__lobby')
    const initial = await lobby.message()
    expect(initial).toMatchObject({ t: 'lobby', v: 1, rooms: [], counts: { rooms: 0, players: 0, bt: 0, stream: 0, openSeats: 0 } })
    const hiddenPayload = JSON.stringify(initial)
    expect(hiddenPayload).not.toContain('secret-bt')
    expect(hiddenPayload).not.toContain('1234')
    expect(hiddenPayload).not.toContain(secretCode)
    expect(hiddenPayload).not.toContain('9999')
    expect(hiddenPayload).not.toContain('127.0.0.1')

    lobby.send({ t: 'ping' })
    expect(await lobby.message()).toMatchObject({ t: 'pong' })

    const btHost = socket(started.base, '/__bt?mode=create&room=open-bt&name=Host')
    expect(await btHost.message()).toMatchObject({ t: 'hi' })
    await btHost.message()
    const opened = await nextLobby(lobby, (message) => message.rooms.length === 1)
    expect(opened.rooms[0]).toMatchObject({
      mode: 'bt', id: 'open-bt', count: 1, max: 8, net: 'auto', players: [{ name: 'Host' }],
    })
    expect(Number.isFinite(opened.rooms[0].createdAt)).toBe(true)
    expect(JSON.stringify(opened)).not.toContain('pass')

    const btGuest = socket(started.base, '/__bt?mode=join&room=open-bt&name=Guest')
    expect(await btGuest.message()).toMatchObject({ t: 'hi' })
    const joined = await nextLobby(lobby, (message) => message.rooms[0]?.count === 2)
    expect(joined.rooms[0].players.map((player: Parsed) => player.name)).toEqual(['Host', 'Guest'])
    expect(joined.counts).toMatchObject({ rooms: 1, players: 2, bt: 1, stream: 0, openSeats: 6 })

    const streamHost = socket(started.base, '/__play?mode=create&name=StreamHost')
    streamHost.send({ t: 'auth', pass: '', gameId: 'demo.swf' })
    const streamHi = await streamHost.message()
    const code = String(streamHi.room)
    await streamHost.message()
    const streamed = await nextLobby(lobby, (message) => message.rooms.some((room: Parsed) => room.mode === 'stream'))
    const streamRoom = streamed.rooms.find((room: Parsed) => room.mode === 'stream')
    expect(streamRoom).toMatchObject({
      mode: 'stream', id: code, count: 1, max: 4, pending: 0, game: 'demo.swf',
      players: [{ name: 'StreamHost', role: 'host' }],
    })
    expect(Number.isFinite(streamRoom.createdAt)).toBe(true)
    expect(streamed.counts).toMatchObject({ rooms: 2, players: 3, bt: 1, stream: 1, openSeats: 9 })

    const streamGuest = socket(started.base, `/__play?mode=join&room=${code}&name=StreamGuest`)
    streamGuest.send({ t: 'auth', pass: '' })
    expect(await streamGuest.message()).toMatchObject({ t: 'wait' })
    const request = await streamHost.message()
    const pending = await nextLobby(lobby, (message) => message.rooms.find((room: Parsed) => room.mode === 'stream')?.pending === 1)
    expect(pending.rooms.find((room: Parsed) => room.mode === 'stream').count).toBe(1)

    streamHost.send({ t: 'approve', id: request.id })
    await streamGuest.message()
    await streamHost.message()
    await streamGuest.message()
    const approved = await nextLobby(lobby, (message) => message.rooms.find((room: Parsed) => room.mode === 'stream')?.count === 2)
    expect(approved.rooms.find((room: Parsed) => room.mode === 'stream')).toMatchObject({
      count: 2, pending: 0,
      players: [{ name: 'StreamHost', role: 'host' }, { name: 'StreamGuest', role: 'guest' }],
    })

    streamHost.client.close()
    await once(streamHost.client, 'close')
    const closed = await nextLobby(lobby, (message) => !message.rooms.some((room: Parsed) => room.mode === 'stream'))
    expect(closed.rooms.map((room: Parsed) => room.id)).toEqual(['open-bt'])

    btHost.client.close()
    await once(btHost.client, 'close')
    const afterHostLeft = await nextLobby(lobby, (message) => message.rooms.find((room: Parsed) => room.id === 'open-bt')?.count === 1)
    expect(afterHostLeft.rooms[0].players.map((player: Parsed) => player.name)).toEqual(['Guest'])
    btGuest.client.close()
    await once(btGuest.client, 'close')
    const empty = await nextLobby(lobby, (message) => message.rooms.length === 0)
    expect(empty.counts).toEqual({ rooms: 0, players: 0, bt: 0, stream: 0, openSeats: 0 })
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
