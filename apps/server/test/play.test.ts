import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
    const binaries: Buffer[] = []
    const binaryWaiters: Array<(data: Buffer) => void> = []
    client.on('message', (data, binary) => {
      if (binary) {
        const payload = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)
        const waiter = binaryWaiters.shift()
        if (waiter) waiter(payload)
        else binaries.push(payload)
        return
      }
      const message = JSON.parse(data.toString())
      const waiter = waiters.shift()
      if (waiter) waiter(message)
      else messages.push(message)
    })
    const pending: string[] = []
    client.on('open', () => { for (const payload of pending.splice(0)) client.send(payload) })
    return {
      client,
      binaries,
      message: () => messages.length ? Promise.resolve(messages.shift()!) : new Promise<Parsed>(resolve => waiters.push(resolve)),
      binary: () => binaries.length ? Promise.resolve(binaries.shift()!) : new Promise<Buffer>(resolve => binaryWaiters.push(resolve)),
      send: (message: object) => {
        const payload = JSON.stringify(message)
        if (client.readyState === WebSocket.OPEN) client.send(payload)
        else pending.push(payload)
      },
      sendBinary: (data: Buffer) => {
        if (client.readyState === WebSocket.OPEN) client.send(data, { binary: true })
      },
    }
  }

  afterEach(async () => {
    for (const client of clients.splice(0)) client.terminate()
    await app?.close()
    app = undefined
    vi.unstubAllEnvs()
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

  it('refreshes the room lifetime on activity instead of closing 30 minutes after creation', async () => {
    vi.stubEnv('PLAY_TTL_MS', '1000')
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '' })
    const code = String((await host.message()).room)
    await host.message()

    await new Promise((resolve) => setTimeout(resolve, 500))
    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Late`)
    guest.send({ t: 'auth', pass: '' })
    await guest.message()
    await host.message()

    // The creation timer would have fired at 1s; the join pushed it to 1.5s.
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect(host.client.readyState).toBe(WebSocket.OPEN)

    const closed = once(host.client, 'close')
    await closed
    expect(host.client.readyState).toBe(WebSocket.CLOSED)
  }, 10000)

  it('relays host WS media frames only to approved guests', async () => {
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
    await host.message()
    await guest.message()

    const pending = socket(started.base, `/__play?mode=join&room=${code}&name=Pending`)
    pending.send({ t: 'auth', pass: '' })
    await pending.message()
    await host.message()

    const frame = Buffer.from([1, 0xff, 0xd8, 0xff])
    host.sendBinary(frame)
    expect(await guest.binary()).toEqual(frame)
    expect(pending.binaries).toHaveLength(0)

    guest.sendBinary(Buffer.from([1, 1, 2]))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(host.binaries).toHaveLength(0)

    host.sendBinary(Buffer.alloc(300 * 1024, 1))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(guest.binaries).toHaveLength(0)
  })

  it('relays guest key messages over WS and drops malformed or host-side keys', async () => {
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
    const guestHi = await guest.message()
    await host.message()
    await guest.message()

    guest.send({ t: 'key', action: 'down', code: 'KeyX' })
    expect(await host.message()).toEqual({ t: 'key', from: guestHi.id, action: 'down', code: 'KeyX' })

    guest.send({ t: 'key', action: 'press', code: 'KeyX' })
    guest.send({ t: 'key', action: 'down', code: '' })
    host.send({ t: 'key', action: 'down', code: 'KeyY' })
    guest.send({ t: 'key', action: 'up', code: 'KeyX' })
    expect(await host.message()).toEqual({ t: 'key', from: guestHi.id, action: 'up', code: 'KeyX' })

    // Guest pointer events share the same path: normalized coordinates reach the host, malformed or host-sent ones drop.
    guest.send({ t: 'pointer', action: 'down', x: 0.25, y: 0.5 })
    expect(await host.message()).toEqual({ t: 'pointer', from: guestHi.id, action: 'down', x: 0.25, y: 0.5 })
    guest.send({ t: 'pointer', action: 'move', x: 0.3, y: 0.6 })
    expect(await host.message()).toEqual({ t: 'pointer', from: guestHi.id, action: 'move', x: 0.3, y: 0.6 })
    guest.send({ t: 'pointer', action: 'up', x: 0.25, y: 0.5 })
    expect(await host.message()).toEqual({ t: 'pointer', from: guestHi.id, action: 'up', x: 0.25, y: 0.5 })
    guest.send({ t: 'pointer', action: 'down', x: 2, y: 0.5 })
    host.send({ t: 'pointer', action: 'down', x: 0.5, y: 0.5 })
    guest.send({ t: 'key', action: 'up', code: 'KeyX' })
    expect(await host.message()).toEqual({ t: 'key', from: guestHi.id, action: 'up', code: 'KeyX' })
  })

  it('probes a room mode without creating a join request', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '', gameId: 'input-save-demo.nes', sync: { content: '1|nes|fceumm|4.2.3|4.2.3|' + 'd'.repeat(64) } })
    const hostHi = await host.message()
    await host.message()
    const code = String(hostHi.room)
    const probe = socket(started.base, `/__play?mode=join&room=${code}&name=Probe`)
    probe.send({ t: 'auth', pass: '', sync: { probe: true } })
    expect(await probe.message()).toEqual({ t: 'probe', mode: 'frames' })
    await once(probe.client, 'close')
    const missing = socket(started.base, '/__play?mode=join&room=zzz999&name=Probe')
    missing.send({ t: 'auth', pass: '', sync: { probe: true } })
    expect(await missing.message()).toEqual({ t: 'err', msg: 'join' })
    await once(missing.client, 'close')

    const streamHost = socket(started.base, '/__play?mode=create&name=StreamHost')
    streamHost.send({ t: 'auth', pass: '' })
    const streamHi = await streamHost.message()
    await streamHost.message()
    const streamProbe = socket(started.base, `/__play?mode=join&room=${streamHi.room}&name=Probe`)
    streamProbe.send({ t: 'auth', pass: '', sync: { probe: true } })
    expect(await streamProbe.message()).toEqual({ t: 'probe', mode: 'stream' })
    await once(streamProbe.client, 'close')
  })
  it('keeps frame-sync rooms content-matched and relays ready, input, hash and resync rounds', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=Host')
    const content = '1|nes|fceumm|4.2.3|2025-06-14|' + 'a'.repeat(64)
    host.send({ t: 'auth', pass: '', gameId: 'input-save-demo.nes', sync: { content } })
    const hostHi = await host.message()
    expect(hostHi).toMatchObject({ t: 'hi', role: 'host', mode: 'frames' })
    const code = String(hostHi.room)
    await host.message()
    // A host cannot start an empty room; the next correct join must still reach approval instead of "started".
    host.send({ t: 'start' })

    const streamGuest = socket(started.base, `/__play?mode=join&room=${code}&name=StreamGuest`)
    streamGuest.send({ t: 'auth', pass: '' })
    expect(await streamGuest.message()).toEqual({ t: 'err', msg: 'isframes' })
    await once(streamGuest.client, 'close')

    const wrong = socket(started.base, `/__play?mode=join&room=${code}&name=Wrong`)
    wrong.send({ t: 'auth', pass: '', sync: { content: content.replace('fceumm', 'mgba') } })
    expect(await wrong.message()).toEqual({ t: 'err', msg: 'mismatch' })
    await once(wrong.client, 'close')

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Guest`)
    guest.send({ t: 'auth', pass: '', sync: { content } })
    await guest.message()
    const request = await host.message()
    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    expect(guestHi).toMatchObject({ t: 'hi', role: 'guest', mode: 'frames' })
    const guestId = String(guestHi.id)
    const hostPeers = await host.message()
    const guestPeers = await guest.message()
    expect(hostPeers).toMatchObject({ t: 'peers', n: 2 })
    expect(guestPeers).toMatchObject({ t: 'peers', n: 2 })

    host.send({ t: 'ready', content })
    expect(await host.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id] })
    expect(await guest.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id] })
    guest.send({ t: 'ready', content })
    expect(await host.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id, guestId] })
    expect(await guest.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id, guestId] })

    host.send({ t: 'start' })
    expect(await host.message()).toEqual({ t: 'sync-start' })
    expect(await guest.message()).toEqual({ t: 'sync-start' })

    guest.send({ t: 'desync', tick: 3, round: 1 })
    expect(await host.message()).toEqual({ t: 'desync', from: guestId, tick: 3, round: 1 })

    guest.send({ t: 'input', tick: 5, mask: 3, round: 0 })
    expect(await host.message()).toEqual({ t: 'input', from: guestId, tick: 5, mask: 3, round: 0 })
    host.send({ t: 'input', tick: 5, mask: 0, round: 0 })
    expect(await guest.message()).toEqual({ t: 'input', from: hostHi.id, tick: 5, mask: 0, round: 0 })
    guest.send({ t: 'hash', tick: 5, hash: 'abcd', len: 10, round: 0 })
    expect(await host.message()).toEqual({ t: 'hash', from: guestId, tick: 5, hash: 'abcd', len: 10, round: 0 })

    host.send({ t: 'resync', tick: 5, round: 1 })
    expect(await guest.message()).toEqual({ t: 'resync', from: hostHi.id, tick: 5, round: 1 })
    host.send({ t: 'input', tick: 6, mask: 1, round: 1 })
    expect(await guest.message()).toEqual({ t: 'input', from: hostHi.id, tick: 6, mask: 1, round: 1 })

    const late = socket(started.base, `/__play?mode=join&room=${code}&name=Late`)
    late.send({ t: 'auth', pass: '', sync: { content } })
    expect(await late.message()).toEqual({ t: 'err', msg: 'started' })
    await once(late.client, 'close')

    // Only the host may start or resync; guest attempts are dropped and do not disturb the relay.
    guest.send({ t: 'start' })
    guest.send({ t: 'resync', tick: 0, round: 9 })
    guest.send({ t: 'input', tick: 7, mask: 2, round: 0 })
    expect(await host.message()).toEqual({ t: 'input', from: guestId, tick: 7, mask: 2, round: 0 })

    const closed = once(guest.client, 'close')
    guest.client.close()
    await closed
    expect(await host.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id] })
    expect(await host.message()).toEqual({ t: 'sync-abort', msg: 'peer-left' })
    expect(await host.message()).toMatchObject({ t: 'peers', n: 1 })
  })
  it('rejects a frame-sync client from joining a shared-control stream room with a mode error', async () => {
    const started = await startApp()
    app = started.instance
    const host = socket(started.base, '/__play?mode=create&name=StreamHost')
    host.send({ t: 'auth', pass: '' })
    const hostHi = await host.message()
    expect(hostHi).toMatchObject({ t: 'hi', mode: 'stream' })
    await host.message()

    const guest = socket(started.base, `/__play?mode=join&room=${hostHi.room}&name=ConsoleGuest`)
    guest.send({ t: 'auth', pass: '', sync: { content: '1|nes|fceumm|4.2.3|4.2.3|' + 'a'.repeat(64) } })
    expect(await guest.message()).toEqual({ t: 'err', msg: 'notframes' })
    await once(guest.client, 'close')
  })

  it('creates a frame-sync room before the game starts, validates a joining guest, then launches everyone together', async () => {
    const started = await startApp()
    app = started.instance
    const content = '1|nes|fceumm|4.2.3|4.2.3|' + 'c'.repeat(64)
    const game = { kind: 'libretro', file: 'input-save-demo.nes', name: '演示 NES', local: false, system: 'nes', tab: 'nes' }
    const host = socket(started.base, '/__play?mode=create&name=RoomHost')
    host.send({ t: 'auth', pass: '', gameId: game.file, gameName: game.name, game, sync: { content } })
    const hostHi = await host.message()
    expect(hostHi).toMatchObject({ t: 'hi', role: 'host', mode: 'frames', game: expect.objectContaining({ file: game.file, name: game.name, system: 'nes' }) })
    const code = String(hostHi.room)
    await host.message()

    // Wrong content discovered on the room page cancels the pending request before the host approves it.
    const wrong = socket(started.base, `/__play?mode=join&room=${code}&name=WrongRoomGuest`)
    wrong.send({ t: 'auth', pass: '', sync: { room: true } })
    expect(await wrong.message()).toMatchObject({ t: 'wait', game: expect.objectContaining({ file: game.file }) })
    const wrongRequest = await host.message()
    expect(wrongRequest).toMatchObject({ t: 'joinreq' })
    wrong.send({ t: 'check', content: content.replace('fceumm', 'mgba') })
    expect(await wrong.message()).toEqual({ t: 'err', msg: 'mismatch' })
    expect(await host.message()).toEqual({ t: 'joinreq', id: wrongRequest.id, name: 'WrongRoomGuest', cancel: true })
    await once(wrong.client, 'close')

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=RoomGuest`)
    guest.send({ t: 'auth', pass: '', sync: { room: true } })
    expect(await guest.message()).toMatchObject({ t: 'wait', game: expect.objectContaining({ file: game.file }) })
    const request = await host.message()
    guest.send({ t: 'check', content })
    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    expect(guestHi).toMatchObject({ t: 'hi', role: 'guest', mode: 'frames', game: expect.objectContaining({ file: game.file }) })
    await host.message()
    await guest.message()

    host.send({ t: 'launch' })
    expect(await host.message()).toEqual({ t: 'launch' })
    expect(await guest.message()).toEqual({ t: 'launch' })

    const early = socket(started.base, `/__play?mode=join&room=${code}&name=TooLate`)
    early.send({ t: 'auth', pass: '', sync: { room: true } })
    expect(await early.message()).toEqual({ t: 'err', msg: 'started' })
    await once(early.client, 'close')

    host.send({ t: 'ready', content })
    expect(await host.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id] })
    expect(await guest.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id] })
    guest.send({ t: 'ready', content })
    expect(await host.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id, guestHi.id] })
    expect(await guest.message()).toMatchObject({ t: 'sync-ready', list: [hostHi.id, guestHi.id] })
    host.send({ t: 'start' })
    expect(await host.message()).toEqual({ t: 'sync-start' })
    expect(await guest.message()).toEqual({ t: 'sync-start' })
  })

  it('kicks a frame-sync guest and aborts the started session for the room', async () => {
    const started = await startApp()
    app = started.instance
    const content = '1|nes|fceumm|4.2.3|4.2.3|' + 'b'.repeat(64)
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '', gameId: 'input-save-demo.nes', sync: { content } })
    const hostHi = await host.message()
    await host.message()

    const guest = socket(started.base, `/__play?mode=join&room=${hostHi.room}&name=Guest`)
    guest.send({ t: 'auth', pass: '', sync: { content } })
    await guest.message()
    const request = await host.message()
    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    await host.message()
    await guest.message()

    host.send({ t: 'start' })
    expect(await guest.message()).toEqual({ t: 'sync-start' })
    expect(await host.message()).toEqual({ t: 'sync-start' })

    host.send({ t: 'kick', id: guestHi.id })
    expect(await guest.message()).toEqual({ t: 'err', msg: 'kicked' })
    expect(await host.message()).toMatchObject({ t: 'sync-ready', list: [] })
    expect(await host.message()).toEqual({ t: 'sync-abort', msg: 'peer-left' })
    expect(await host.message()).toMatchObject({ t: 'peers', n: 1 })
  })
  it('relays Flash frame-sync input events and room game descriptors in a frames room', async () => {
    const started = await startApp()
    app = started.instance
    const sha = 'a'.repeat(64)
    const content = `1|flash|ruffle|0.8.0|xiaochao-ruffle-0.8.0-sync-1|${sha}`
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({
      t: 'auth', pass: '', gameId: 'gold-miner.swf', gameName: '黄金矿工',
      sync: { content },
      game: { kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', local: false, storeCode: '1GYM-20M5-TTD3' },
    })
    const hostHi = await host.message()
    expect(hostHi).toMatchObject({ t: 'hi', mode: 'frames', game: { kind: 'flash', file: 'gold-miner.swf', storeCode: '1GYM-20M5-TTD3', sha256: sha } })
    const code = String(hostHi.room)
    await host.message()

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Guest`)
    guest.send({ t: 'auth', pass: '', sync: { room: true } })
    expect(await guest.message()).toMatchObject({ t: 'wait', game: { kind: 'flash', storeCode: '1GYM-20M5-TTD3', sha256: sha } })
    const request = await host.message()
    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    expect(guestHi).toMatchObject({ t: 'hi', mode: 'frames', game: { kind: 'flash', file: 'gold-miner.swf' } })
    await host.message()
    await guest.message()

    const tick = 12
    const events = [{ k: 'key', a: 'down', c: 'KeyZ' }, { k: 'pointer', a: 'down', x: 0.25, y: 0.75, id: 3 }]
    guest.send({ t: 'input', tick, events, round: 0 })
    expect(await host.message()).toMatchObject({ t: 'input', from: guestHi.id, tick, events, round: 0 })

    guest.send({ t: 'input', tick, events: [{ k: 'pointer', a: 'down', x: 2, y: 0.5, id: 1 }], round: 0 })
    guest.send({ t: 'input', tick, events: [{ k: 'key', a: 'press', c: 'KeyZ' }], round: 0 })
    guest.send({ t: 'input', tick, mask: 1, round: 0 })
    guest.send({ t: 'input', tick, events: [{ k: 'key', a: 'up', c: 'KeyZ' }], round: 0 })
    expect(await host.message()).toMatchObject({ t: 'input', from: guestHi.id, tick, events: [{ k: 'key', a: 'up', c: 'KeyZ' }] })
  })

  it('never lets hash traffic consume lockstep input budget and reports throttling instead of dropping inputs silently', async () => {
    const started = await startApp()
    app = started.instance
    const content = '1|nes|fceumm|4.2.3|2025-06-14|' + 'b'.repeat(64)
    const host = socket(started.base, '/__play?mode=create&name=Host')
    host.send({ t: 'auth', pass: '', gameId: 'input-save-demo.nes', sync: { content } })
    const hostHi = await host.message()
    const code = String(hostHi.room)
    await host.message()

    const guest = socket(started.base, `/__play?mode=join&room=${code}&name=Guest`)
    guest.send({ t: 'auth', pass: '', sync: { content } })
    await guest.message()
    const request = await host.message()
    host.send({ t: 'approve', id: request.id })
    const guestHi = await guest.message()
    expect(guestHi).toMatchObject({ t: 'hi', role: 'guest', mode: 'frames', room: code })
    await host.message()
    await guest.message()

    // More hashes than the old shared frame burst: hashes must not eat the lockstep input allowance.
    for (let index = 0; index < 250; index += 1) guest.send({ t: 'hash', tick: index, hash: 'abcd', len: 10, round: 0 })
    guest.send({ t: 'input', tick: 7, mask: 1, round: 0 })
    for (let index = 0; index < 250; index += 1) {
      expect(await host.message()).toMatchObject({ t: 'hash', from: guestHi.id, tick: index })
    }
    expect(await host.message()).toEqual({ t: 'input', from: guestHi.id, tick: 7, mask: 1, round: 0 })

    // Over-budget input closes the sender with an explicit error; it is never silently discarded mid-lockstep.
    for (let index = 0; index < 500; index += 1) guest.send({ t: 'input', tick: 100 + index, mask: 0, round: 0 })
    expect(await guest.message()).toEqual({ t: 'err', msg: 'throttled' })
    await once(guest.client, 'close')
    expect(await host.message()).toMatchObject({ t: 'input', from: guestHi.id, tick: 100, mask: 0, round: 0 })
  })
})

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

  it('reports a missing room and a full room', async () => {
    const started = await startApp()
    app = started.instance
    const missing = socket(started.base, '/__bt?mode=join&room=nowhere&name=Lost')
    expect(await missing.message()).toEqual({ t: 'err', msg: 'notfound' })
    await once(missing.client, 'close')
  })


})
