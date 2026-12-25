import type { IncomingMessage } from 'node:http'
import { connect as tcpConnect } from 'node:net'
import crypto from 'node:crypto'
import { connect as tlsConnect } from 'node:tls'
import { WebSocketServer, WebSocket } from 'ws'
import { clientAddress } from '../common/http-response.js'

export function createWebSocketRuntime() {
  const wss = new WebSocketServer({ noServer: true })
  const aliveClients = new WeakSet<WebSocket>()
  function handleUpgrade(req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) {
    const path = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`).pathname
    if (path === '/__proxy' || path === '/__bt' || path === '/__play' || path === '/__lobby') {
      wss.handleUpgrade(req, socket, head, ws => handleSocket(path, req, ws))
    } else socket.destroy()
  }
  // Application-level liveness for every socket: a half-open connection must not keep a room or lobby slot occupied.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!aliveClients.has(ws)) { try { ws.terminate() } catch {} ; continue }
      aliveClients.delete(ws)
      try { ws.ping() } catch { try { ws.terminate() } catch {} }
    }
  }, 30_000)
  heartbeat.unref?.()

  type Radio = { ws: WebSocket; addr: string; name: string; services: Map<string, string>; links: Set<number>; room: string }
  const rooms = new Map<string, { pass: string; net: string; createdAt: number; peers: Map<string, Radio> }>()
  const links = new Map<number, [Radio, Radio]>()
  let nextLink = 0
  const proxySockets = new Set<import('node:net').Socket>()
  const lobbyClients = new Set<WebSocket>()

  function send(r: Radio, message: object) { if (r.ws.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify(message)) }
  /** Tells the lobby why it cannot enter before closing: a silent close looks like a dead button in the UI. */
  function btFail(ws: WebSocket, msg: string) {
    try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'err', msg })) } catch {}
    try { ws.close() } catch {}
  }
  function notifyPeers(room: { peers: Map<string, Radio> }) {
    const list = [...room.peers.keys()]
    const names = Object.fromEntries([...room.peers.entries()].map(([addr, peer]) => [addr, String(peer.name || '').slice(0, 24)]))
    for (const peer of room.peers.values()) send(peer, { t: 'peers', n: list.length, list, names })
    lobbyBroadcast()
  }

  function handleBt(req: IncomingMessage, ws: WebSocket) {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const mode = url.searchParams.get('mode') ?? 'near'
    const roomKey = mode === 'near' ? `n:${clientAddress(req)}` : `r:${(url.searchParams.get('room') ?? '').trim().toLowerCase()}`
    const pass = url.searchParams.get('pass') ?? ''
    let room = rooms.get(roomKey)
    if (!room) {
      if (mode === 'join') return btFail(ws, 'notfound')
      room = { pass, net: url.searchParams.get('net') === 'turn' ? 'turn' : 'auto', createdAt: Date.now(), peers: new Map() }
      rooms.set(roomKey, room)
    // Keep the keys the shipped J2ME client already translates (`taken`/`badpass`): an installed APK cannot be
    // updated with the server.
    } else if (mode === 'create') return btFail(ws, 'taken')
    else if (room.pass !== pass) return btFail(ws, 'badpass')
    if (room.peers.size >= 8) return btFail(ws, 'full')
    let addr = (url.searchParams.get('addr') ?? '').toUpperCase()
    if (!/^[0-9A-F]{12}$/.test(addr) || room.peers.has(addr)) addr = crypto.randomBytes(6).toString('hex').toUpperCase()
    const radio: Radio = { ws, addr, name: url.searchParams.get('name') || `J2ME-${addr.slice(-4)}`, services: new Map(), links: new Set(), room: roomKey }
    room.peers.set(addr, radio)
    send(radio, { t: 'hi', addr, name: radio.name, ice: null, net: room.net }); notifyPeers(room)
    ws.on('message', (raw, binary) => {
      if (binary) return relayBtData(radio, raw as Buffer)
      try {
        const message: unknown = JSON.parse(raw.toString())
        if (!message || typeof message !== 'object' || Array.isArray(message)) return ws.close()
        btControl(radio, message)
      } catch {
        ws.close()
      }
    })
    ws.on('close', () => leaveBt(radio))
  }

  function leaveBt(r: Radio) {
    const room = rooms.get(r.room); if (!room) return
    room.peers.delete(r.addr)
    for (const link of r.links) { const pair = links.get(link); if (!pair) continue; const other = pair[0] === r ? pair[1] : pair[0]; other.links.delete(link); send(other, { t: 'close', link, gone: 1 }); links.delete(link) }
    if (!room.peers.size) { rooms.delete(r.room); lobbyBroadcast() } else notifyPeers(room)
  }

  function btControl(r: Radio, m: any) {
    const room = rooms.get(r.room); if (!room) return
    const peers = room.peers; let reply: any
    if (m.t === 'inq') reply = { t: 'inq', q: m.q, devs: [...peers.values()].filter(p => p !== r).map(p => [p.addr, '5a020c', p.name]) }
    else if (m.t === 'sdp') { const p = peers.get(m.addr); reply = { t: 'sdp', q: m.q, recs: p ? [...p.services.entries()] : null } }
    else if (m.t === 'reg') { if (String(m.attrs).length <= 8192) r.services.set(String(m.key).slice(0, 8), String(m.attrs)); return }
    else if (m.t === 'unreg') { r.services.delete(m.key); return }
    else if (m.t === 'conn') {
      const p = peers.get(m.addr); if (!p || p === r) reply = { t: 'conn', q: m.q, link: -1 }
      else if (!p.services.has(m.key)) reply = { t: 'conn', q: m.q, link: -2 }
      else { p.services.delete(m.key); const link = ++nextLink; links.set(link, [r, p]); r.links.add(link); p.links.add(link); reply = { t: 'conn', q: m.q, link, name: p.name }; send(p, { t: 'in', key: m.key, link, peer: r.addr, name: r.name }) }
    } else if (m.t === 'sig' || m.t === 'p2p') { const p = peers.get(m.to); if (p) send(p, { ...m, from: r.addr }) ; return }
    else if (m.t === 'close') { const pair = links.get(m.link); if (!pair || !pair.includes(r)) return; const other = pair[0] === r ? pair[1] : pair[0]; links.delete(m.link); r.links.delete(m.link); other.links.delete(m.link); send(other, { t: 'close', link: m.link }); return }
    if (reply) send(r, reply)
  }

  function relayBtData(r: Radio, data: Buffer) { if (data.length < 4) return; const link = data.readUInt32BE(0); const pair = links.get(link); if (!pair || !pair.includes(r)) return; const other = pair[0] === r ? pair[1] : pair[0]; if (other.ws.readyState === WebSocket.OPEN) other.ws.send(data)
  }

  /* ---------- Flash shared control: /__play signaling ---------- */
  type PlayPeer = { ws: WebSocket; id: string; name: string; role: 'host' | 'guest'; room: string }
  type PlayGame = {
    kind: 'libretro' | 'flash'
    file: string
    name: string
    local: boolean
    system: string
    tab: string
    sha256: string
    storeCode: string
  }
  type PlayRoom = {
    code: string
    mode: 'stream' | 'frames'
    syncContent: string
    game: PlayGame
    launched: boolean
    started: boolean
    ready: Set<string>
    pass: string | null
    gameId: string
    gameName: string
    createdAt: number
    host: PlayPeer | null
    guests: Map<string, PlayPeer>
    pending: Map<string, { ws: WebSocket; id: string; name: string }>
    lastActiveAt: number
    timer: ReturnType<typeof setTimeout> | null
    mediaTokens: number
    mediaRefilledAt: number
    lastMediaAt: number
  }
  const playRooms = new Map<string, PlayRoom>()
  const MAX_GUESTS = 3
  // Tests shorten this to exercise room lifetime without waiting half an hour.
  const playTtlEnv = Number(process.env.PLAY_TTL_MS)
  const PLAY_TTL_MS = Number.isFinite(playTtlEnv) && playTtlEnv >= 100 ? playTtlEnv : 30 * 60 * 1000
  const PLAY_MAX_MESSAGE = 64 * 1024
  const PLAY_MAX_FRAME = 256 * 1024
  const PLAY_MEDIA_BYTES_PER_SECOND = 1536 * 1024
  const PLAY_MEDIA_BURST = 2 * 1024 * 1024
  const PLAY_MEDIA_MIN_INTERVAL = 20
  const PLAY_GUEST_BUFFER_LIMIT = 512 * 1024
  const PLAY_SEND_BUFFER_LIMIT = 1024 * 1024
  const PLAY_KEY_BURST = 120
  const PLAY_KEY_RATE = 60
  const PLAY_POINTER_BURST = 240
  const PLAY_POINTER_RATE = 120
  // Frame-sync input is lockstep state, so it must never be silently dropped. Budget covers 120fps input plus
  // jitter; hash/ready/resync control messages have their own path and do not consume input tokens.
  const PLAY_INPUT_BURST = 480
  const PLAY_INPUT_RATE = 240
  const PLAY_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

  function playCode() {
    for (;;) {
      let code = ''
      for (let index = 0; index < 6; index += 1) code += PLAY_CODE_ALPHABET[crypto.randomInt(PLAY_CODE_ALPHABET.length)]
      if (!playRooms.has(code)) return code
    }
  }

  const playSend = (peer: { ws: WebSocket } | null | undefined, message: object) => {
    const ws = peer?.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    // A slow client has to be disconnected, never skipped: skipping one lockstep input stalls every peer forever.
    if (ws.bufferedAmount > PLAY_SEND_BUFFER_LIMIT) { try { ws.terminate() } catch {} ; return false }
    try { ws.send(JSON.stringify(message)); return true } catch { try { ws.terminate() } catch {} ; return false }
  }
  const playEveryone = (room: PlayRoom, message: object) => {
    playSend(room.host, message)
    for (const guest of room.guests.values()) playSend(guest, message)
  }
  const playOthers = (room: PlayRoom, sender: PlayPeer, message: object) => {
    if (room.host && room.host !== sender) playSend(room.host, message)
    for (const guest of room.guests.values()) if (guest !== sender) playSend(guest, message)
  }
  const cleanText = (value: unknown, max: number) => String(value || '').trim().slice(0, max)
  function parsePlayGame(message: any, gameId: string, gameName: string, syncContent: string): PlayGame {
    const raw = message && typeof message === 'object' && message.game && typeof message.game === 'object' ? message.game : {}
    const parts = syncContent.split('|')
    const sha256 = /^[0-9a-f]{64}$/i.test(parts[5] || '') ? parts[5].toLowerCase() : ''
    const file = cleanText(raw.file ?? gameId, 120)
    const name = cleanText(raw.name ?? gameName, 60)
    if (raw.kind === 'flash') {
      const code = cleanText(raw.storeCode, 64)
      return {
        kind: 'flash', file, name: name || file || 'Flash', local: raw.local === true, system: '', tab: 'flash', sha256,
        storeCode: /^[A-Za-z0-9-]{1,64}$/.test(code) ? code.toUpperCase() : '',
      }
    }
    const rawSystem = cleanText(raw.system, 16).toLowerCase()
    const system = ['nes', 'gb', 'gbc', 'gba'].includes(rawSystem) ? rawSystem : ''
    const rawTab = cleanText(raw.tab, 8).toLowerCase()
    const tab = ['nes', 'fc', 'gb', 'gbc', 'gba'].includes(rawTab) ? rawTab : (system || 'nes')
    return { kind: 'libretro', file, name: name || file, local: raw.local === true, system, tab, sha256, storeCode: '' }
  }

  /** Bounded shared-control input events for Flash frame-sync rooms: keyboard edges and normalized pointer moves. */
  function playFlashEvents(value: unknown): Array<Record<string, unknown>> | null {
    if (!Array.isArray(value) || value.length > 32) return null
    const list: Array<Record<string, unknown>> = []
    for (const item of value) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null
      const raw = item as Record<string, unknown>
      if (raw.k === 'key') {
        const code = typeof raw.c === 'string' ? raw.c : ''
        if ((raw.a !== 'down' && raw.a !== 'up') || !/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(code)) return null
        list.push({ k: 'key', a: raw.a, c: code })
        continue
      }
      if (raw.k === 'pointer') {
        if (!['down', 'move', 'up', 'cancel'].includes(String(raw.a))) return null
        const x = Number(raw.x)
        const y = Number(raw.y)
        const id = Number(raw.id)
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null
        if (!Number.isInteger(id) || id < 0 || id > 64) return null
        list.push({ k: 'pointer', a: raw.a, x, y, id })
        continue
      }
      return null
    }
    return list
  }
  const syncReadyList = (room: PlayRoom) => {
    const present = new Set([room.host?.id, ...room.guests.keys()].filter(Boolean) as string[])
    for (const id of [...room.ready]) if (!present.has(id)) room.ready.delete(id)
    return [...room.ready]
  }
  const playHash = (pass: string) => crypto.createHash('sha256').update(String(pass)).digest('hex')

  function playAllowMedia(room: PlayRoom, bytes: number) {
    const now = Date.now()
    if (now - room.lastMediaAt < PLAY_MEDIA_MIN_INTERVAL) return false
    const elapsed = Math.max(0, now - room.mediaRefilledAt)
    room.mediaTokens = Math.min(PLAY_MEDIA_BURST, room.mediaTokens + (elapsed * PLAY_MEDIA_BYTES_PER_SECOND) / 1000)
    room.mediaRefilledAt = now
    if (room.mediaTokens < bytes) return false
    room.mediaTokens -= bytes
    room.lastMediaAt = now
    return true
  }

  /** Forwards a host's opaque binary WS media frame (1 kind byte + payload) to approved guests. */
  function playRelayMedia(room: PlayRoom, sender: PlayPeer, raw: Buffer) {
    if (playRooms.get(room.code) !== room) return
    if (sender.role !== 'host' || raw.length <= 1 || raw.length > PLAY_MAX_FRAME || raw[0] !== 1) return
    if (!playAllowMedia(room, raw.length)) return
    for (const guest of room.guests.values()) {
      if (guest.ws.readyState !== WebSocket.OPEN) continue
      if (guest.ws.bufferedAmount > PLAY_GUEST_BUFFER_LIMIT) continue
      guest.ws.send(raw, { binary: true })
    }
  }

  function playPeers(room: PlayRoom) {
    const list = [
      ...(room.host ? [{ id: room.host.id, name: room.host.name, role: 'host' }] : []),
      ...[...room.guests.values()].map((peer) => ({ id: peer.id, name: peer.name, role: 'guest' })),
    ]
    const message = { t: 'peers', n: list.length, list }
    playSend(room.host, message)
    for (const guest of room.guests.values()) playSend(guest, message)
    lobbyBroadcast()
  }

  // Every join/approval/signal is activity: the room closes only after the last action, not 30 minutes after creation.
  function playTouch(room: PlayRoom) {
    room.lastActiveAt = Date.now()
    if (room.timer) clearTimeout(room.timer)
    room.timer = setTimeout(() => playCloseRoom(room, 'closed'), PLAY_TTL_MS)
    room.timer.unref?.()
  }

  function playCloseRoom(room: PlayRoom, message = 'closed') {
    // A timer created before this room was replaced must not close a newer room that reused the same code.
    if (playRooms.get(room.code) !== room) return
    if (room.timer) clearTimeout(room.timer)
    room.timer = null
    playRooms.delete(room.code)
    playSend(room.host, { t: 'err', msg: message })
    for (const guest of room.guests.values()) playSend(guest, { t: 'err', msg: message })
    for (const pending of room.pending.values()) playSend({ ws: pending.ws }, { t: 'err', msg: message })
    const clients = [room.host, ...room.guests.values(), ...room.pending.values()].filter(Boolean) as Array<{ ws: WebSocket }>
    for (const client of clients) { try { client.ws.close() } catch {} }
    room.host = null
    room.guests.clear()
    room.pending.clear()
    lobbyBroadcast()
  }

  function playGuestLeft(room: PlayRoom, id: string) {
    room.guests.delete(id)
    if (room.mode === 'frames') {
      room.ready.delete(id)
      playEveryone(room, { t: 'sync-ready', list: syncReadyList(room) })
      if (room.started) {
        room.started = false
        playEveryone(room, { t: 'sync-abort', msg: 'peer-left' })
      }
    }
    playPeers(room)
  }

  function playLeave(room: PlayRoom, peer: PlayPeer) {
    if (peer.role === 'host') playCloseRoom(room, 'closed')
    else playGuestLeft(room, peer.id)
  }

  function handlePlay(req: IncomingMessage, ws: WebSocket) {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const mode = url.searchParams.get('mode') === 'join' ? 'join' : 'create'
    const requested = (url.searchParams.get('room') ?? '').trim().toLowerCase()
    const name = (url.searchParams.get('name') ?? '').trim().slice(0, 24) || `Player-${crypto.randomBytes(2).toString('hex')}`
    let room: PlayRoom | null = null
    let peer: PlayPeer | null = null
    let authed = false
    let closed = false
    let keyTokens = PLAY_KEY_BURST
    let keyRefilledAt = Date.now()
    let pointerTokens = PLAY_POINTER_BURST
    let pointerRefilledAt = Date.now()
    let inputTokens = PLAY_INPUT_BURST
    let inputRefilledAt = Date.now()

    const fail = (msg: string) => { playSend({ ws }, { t: 'err', msg }); try { ws.close() } catch {} }

    const authenticate = (message: any) => {
      if (authed) return
      const pass = typeof message.pass === 'string' ? message.pass.slice(0, 80) : ''
      const gameId = typeof message.gameId === 'string' ? message.gameId.slice(0, 120) : ''
      const gameName = typeof message.gameName === 'string' ? message.gameName.trim().slice(0, 60) : ''
      const syncContent = typeof message.sync?.content === 'string' ? message.sync.content.trim().slice(0, 512) : ''
      const joinRoomPage = message.sync?.room === true
      authed = true
      if (mode === 'create') {
        const code = requested && /^[a-z0-9]{6}$/.test(requested) ? requested : playCode()
        if (playRooms.has(code)) return fail('full')
        room = {
          code, mode: syncContent ? 'frames' : 'stream', syncContent, game: parsePlayGame(message, gameId, gameName, syncContent),
          launched: false, started: false, ready: new Set(),
          pass: pass ? playHash(pass) : null, gameId, gameName, createdAt: Date.now(), host: null, guests: new Map(), pending: new Map(),
          lastActiveAt: Date.now(), timer: null, mediaTokens: PLAY_MEDIA_BURST, mediaRefilledAt: Date.now(), lastMediaAt: 0,
        }
        playRooms.set(code, room)
        peer = { ws, id: crypto.randomBytes(6).toString('hex'), name, role: 'host', room: code }
        room.host = peer
      } else if (message.sync?.probe === true) {
        // A single join form asks which room page to open before knowing what kind of room the code belongs to.
        // The probe reveals only the room mode and validates the password; it does not create a pending request.
        const target = playRooms.get(requested) || null
        if (!target || (target.pass && target.pass !== playHash(pass))) return fail('join')
        if (target.mode === 'frames' && (target.launched || target.started)) return fail('started')
        if (target.guests.size >= MAX_GUESTS) return fail('full')
        playSend({ ws }, { t: 'probe', mode: target.mode })
        try { ws.close() } catch {}
        return
      } else {
        room = playRooms.get(requested) || null
        if (!room || (room.pass && room.pass !== playHash(pass))) return fail('join')
        if (joinRoomPage) {
          if (room.mode !== 'frames') return fail('notframes')
          if (room.launched || room.started) return fail('started')
        } else if (room.mode === 'frames') {
          if (!syncContent) return fail('isframes')
          if (syncContent !== room.syncContent) return fail('mismatch')
          if (room.launched || room.started) return fail('started')
        } else if (syncContent) return fail('notframes')
        if (room.guests.size >= MAX_GUESTS) return fail('full')
        if (room.pending.size >= 3) return fail('throttled')
        const pending = { ws, id: crypto.randomBytes(6).toString('hex'), name }
        room.pending.set(pending.id, pending)
        playSend(room.host, { t: 'joinreq', id: pending.id, name })
        playSend({ ws }, room.mode === 'frames' ? { t: 'wait', game: room.game } : { t: 'wait' })
        lobbyBroadcast()
      }
      if (!room) return
      if (mode === 'create') {
        playSend({ ws }, { t: 'hi', id: peer!.id, role: 'host', room: room.code, gameId: room.gameId, mode: room.mode, ice: null, ...(room.mode === 'frames' ? { game: room.game } : {}) })
        playPeers(room)
      }
      playTouch(room)
    }

    const approve = (message: any) => {
      if (!room || !peer || peer.role !== 'host') return
      const pending = room.pending.get(String(message.id))
      if (!pending) return
      room.pending.delete(pending.id)
      if (room.mode === 'frames' && (room.started || room.launched)) { playSend({ ws: pending.ws }, { t: 'err', msg: 'started' }); try { pending.ws.close() } catch {} lobbyBroadcast(); return }
      if (room.guests.size >= MAX_GUESTS) { playSend({ ws: pending.ws }, { t: 'err', msg: 'full' }); lobbyBroadcast(); return }
      const guest: PlayPeer = { ws: pending.ws, id: pending.id, name: pending.name, role: 'guest', room: room.code }
      room.guests.set(guest.id, guest)
      playSend(guest, { t: 'hi', id: guest.id, role: 'guest', room: room.code, gameId: room.gameId, mode: room.mode, ice: null, ...(room.mode === 'frames' ? { game: room.game } : {}) })
      playPeers(room)
    }

    const onMessage = (raw: Buffer, binary: boolean) => {
      if (binary) {
        if (room && playRooms.get(room.code) === room && peer?.role === 'host') {
          playTouch(room)
          playRelayMedia(room, peer, raw)
        }
        return
      }
      if (raw.length > PLAY_MAX_MESSAGE) return ws.close()
      let message: any
      try { message = JSON.parse(raw.toString()) } catch { return ws.close() }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return ws.close()
      if (!authed) {
        if (message.t !== 'auth') return ws.close()
        authenticate(message)
        return
      }
      if (!room) return
      playTouch(room)
      if (message.t === 'approve') { approve(message); return }
      if (room.mode === 'frames') {
        // A guest waiting for approval can pre-validate its ROM/core signature as soon as the room page receives the
        // game info. A mismatch drops the request before the host ever has to approve it.
        if (!peer) {
          const pending = [...room.pending.values()].find((item) => item.ws === ws)
          if (pending && message.t === 'check') {
            const content = typeof message.content === 'string' ? message.content.trim() : ''
            if (!content || content !== room.syncContent) {
              room.pending.delete(pending.id)
              playSend(room.host, { t: 'joinreq', id: pending.id, name: pending.name, cancel: true })
              fail('mismatch')
              lobbyBroadcast()
            }
            return
          }
        }
        const sender = peer ?? [...room.guests.values()].find((guest) => guest.ws === ws) ?? null
        if (!sender) return
        const isHost = sender.id === room.host?.id
        const tick = Number(message.tick)
        const validTick = Number.isInteger(tick) && tick >= 0 && tick <= 1_000_000_000
        if (message.t === 'check') {
          const content = typeof message.content === 'string' ? message.content.trim() : ''
          if (content && content === room.syncContent) return
          playSend(sender, { t: 'err', msg: 'mismatch' })
          try { sender.ws.close() } catch {}
          if (!isHost) playGuestLeft(room, sender.id)
          return
        }
        if (message.t === 'ready') {
          const content = typeof message.content === 'string' ? message.content.trim() : ''
          if (!content || content !== room.syncContent) {
            playSend(sender, { t: 'err', msg: 'mismatch' })
            try { sender.ws.close() } catch {}
            return
          }
          if (room.ready.has(sender.id)) return
          room.ready.add(sender.id)
          playEveryone(room, { t: 'sync-ready', list: syncReadyList(room) })
          return
        }
        if (message.t === 'launch') {
          if (!isHost || room.launched) return
          if (room.guests.size < 1) return
          room.launched = true
          playEveryone(room, { t: 'launch' })
          return
        }
        if (message.t === 'start') {
          if (!isHost || room.guests.size < 1) return
          room.launched = true
          room.started = true
          playEveryone(room, { t: 'sync-start' })
          return
        }
        if (message.t === 'input') {
          const now = Date.now()
          inputTokens = Math.min(PLAY_INPUT_BURST, inputTokens + ((now - inputRefilledAt) * PLAY_INPUT_RATE) / 1000)
          inputRefilledAt = now
          if (inputTokens < 1) {
            playSend({ ws }, { t: 'err', msg: 'throttled' })
            try { ws.close() } catch {}
            return
          }
          inputTokens -= 1
          const round = message.round === undefined ? 0 : Number(message.round)
          if (!validTick || !Number.isInteger(round) || round < 0 || round > 1_000_000) return
          if (message.events !== undefined) {
            if (room.game.kind !== 'flash') return
            const events = playFlashEvents(message.events)
            if (!events) return
            playOthers(room, sender, { t: 'input', from: sender.id, tick, events, round })
            return
          }
          if (room.game.kind === 'flash') return
          const mask = Number(message.mask)
          if (!Number.isInteger(mask) || mask < 0 || mask > 0xffff) return
          playOthers(room, sender, { t: 'input', from: sender.id, tick, mask, round })
          return
        }
        if (message.t === 'hash') {
          const hash = typeof message.hash === 'string' ? message.hash : ''
          const length = Number(message.len)
          const round = message.round === undefined ? 0 : Number(message.round)
          if (!validTick || !/^[0-9a-f]{1,80}$/i.test(hash) || !Number.isInteger(length) || length < 0) return
          if (!Number.isInteger(round) || round < 0 || round > 1_000_000) return
          playOthers(room, sender, { t: 'hash', from: sender.id, tick, hash, len: length, round })
          return
        }
        if (message.t === 'desync') {
          const round = message.round === undefined ? 0 : Number(message.round)
          if (!validTick || !Number.isInteger(round) || round < 0 || round > 1_000_000) return
          playOthers(room, sender, { t: 'desync', from: sender.id, tick, round })
          return
        }
        if (message.t === 'resync') {
          if (!isHost) return
          const replayTick = Number(message.tick)
          const round = Number(message.round)
          if (!Number.isInteger(replayTick) || replayTick < -1 || replayTick > 1_000_000_000) return
          if (!Number.isInteger(round) || round < 0 || round > 1_000_000) return
          playOthers(room, sender, { t: 'resync', from: sender.id, tick: replayTick, round })
          return
        }
        if (message.t === 'key' || message.t === 'sig') return
      }
      if (message.t === 'key') {
        const sender = peer ?? [...room.guests.values()].find((guest) => guest.ws === ws) ?? null
        if (!sender || sender.role !== 'guest' || !room.host) return
        if (message.action !== 'down' && message.action !== 'up') return
        if (typeof message.code !== 'string' || !message.code || message.code.length > 40) return
        const now = Date.now()
        keyTokens = Math.min(PLAY_KEY_BURST, keyTokens + ((now - keyRefilledAt) * PLAY_KEY_RATE) / 1000)
        keyRefilledAt = now
        if (keyTokens < 1) return
        keyTokens -= 1
        playSend(room.host, { t: 'key', from: sender.id, action: message.action, code: message.code })
        return
      }
      if (message.t === 'pointer') {
        const sender = peer ?? [...room.guests.values()].find((guest) => guest.ws === ws) ?? null
        if (!sender || sender.role !== 'guest' || !room.host) return
        if (!['down', 'move', 'up', 'cancel'].includes(message.action)) return
        const x = Number(message.x)
        const y = Number(message.y)
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return
        const now = Date.now()
        pointerTokens = Math.min(PLAY_POINTER_BURST, pointerTokens + ((now - pointerRefilledAt) * PLAY_POINTER_RATE) / 1000)
        pointerRefilledAt = now
        if (pointerTokens < 1) return
        pointerTokens -= 1
        playSend(room.host, { t: 'pointer', from: sender.id, action: message.action, x, y })
        return
      }
      if (message.t === 'reject') {
        if (peer?.role !== 'host') return
        const pending = room.pending.get(String(message.id))
        if (!pending) return
        room.pending.delete(pending.id)
        playSend({ ws: pending.ws }, { t: 'err', msg: 'rejected' })
        try { pending.ws.close() } catch {}
        lobbyBroadcast()
        return
      }
      if (message.t === 'kick') {
        if (peer?.role !== 'host') return
        const guest = room.guests.get(String(message.id))
        if (!guest) return
        playSend(guest, { t: 'err', msg: 'kicked' })
        try { guest.ws.close() } catch {}
        playGuestLeft(room, guest.id)
        return
      }
      if (message.t === 'sig') {
        // A guest is approved from the host's closure, so this socket's own `peer` can still be null.
        const sender = peer
          ?? [...room.guests.values()].find((guest) => guest.ws === ws)
          ?? (room.host?.ws === ws ? room.host : null)
        if (!sender) return
        const targetId = String(message.to ?? '')
        const target = sender.role === 'host' ? room.guests.get(targetId) : room.host
        if (!target || String(message.payload ?? '').length > 32 * 1024) return
        playSend(target, { t: 'sig', from: sender.id, payload: message.payload })
        return
      }
      if (message.t === 'bye') { try { ws.close() } catch {} }
    }

    ws.on('message', onMessage)
    ws.on('close', () => {
      if (closed) return
      closed = true
      if (!room || !playRooms.has(room.code)) return
      if (peer) { playLeave(room, peer); return }
      for (const [id, pending] of room.pending) if (pending.ws === ws) {
        room.pending.delete(id)
        playSend(room.host, { t: 'joinreq', id: pending.id, name: pending.name, cancel: true })
        lobbyBroadcast()
      }
      // A guest is approved from the host's closure, so this socket's own `peer` may still be null.
      for (const [id, guest] of room.guests) {
        if (guest.ws !== ws) continue
        playGuestLeft(room, id)
        return
      }
    })
    ws.on('error', () => { try { ws.close() } catch {} })
  }

  /* ---------- Public lobby directory: /__lobby ---------- */
  // Shared control (/__play) is the only public lobby mode. Password-protected and full rooms are never exposed.
  // Member names are display names only; passwords, addresses, sockets and room tokens stay on the server. J2ME
  // Bluetooth /__bt rooms remain an in-game data plane but do not appear in the lobby directory.
  const LOBBY_MAX_CLIENTS = 200
  const lobbyName = (name: unknown) => String(name || '玩家').trim().slice(0, 24) || '玩家'

  function lobbySnapshot() {
    const list: Array<Record<string, unknown>> = []
    for (const room of playRooms.values()) {
      // Public rooms: the legacy stream mode and the deterministic Flash frame-sync rooms. Classic console rooms stay
      // private to the room page because their game is chosen after the host starts. Flash rooms still use the stream
      // directory entry shape so existing lobby cards and filters keep working.
      const flashRoom = room.mode === 'frames' && room.game.kind === 'flash'
      if (room.mode !== 'stream' && !flashRoom) continue
      if (!room.host || room.pass || room.guests.size >= MAX_GUESTS) continue
      if (room.launched || room.started) continue
      list.push({
        mode: 'stream', id: room.code, count: 1 + room.guests.size, max: 1 + MAX_GUESTS, pending: room.pending.size,
        createdAt: room.createdAt, game: String((flashRoom ? room.game.file : room.gameId) || '').slice(0, 120),
        gameName: flashRoom ? room.game.name : room.gameName,
        players: [
          { name: lobbyName(room.host.name), role: 'host' },
          ...[...room.guests.values()].map(guest => ({ name: lobbyName(guest.name), role: 'guest' })),
        ],
      })
    }
    list.sort((a, b) => String(a.id).localeCompare(String(b.id)))
    const players = list.reduce((total, room) => total + Number(room.count), 0)
    const openSeats = list.reduce((total, room) => total + Math.max(0, Number(room.max) - Number(room.count)), 0)
    return {
      t: 'lobby', v: 1, at: Date.now(), rooms: list,
      counts: { rooms: list.length, players, stream: list.length, openSeats },
    }
  }

  function lobbyBroadcast() {
    if (!lobbyClients.size) return
    let payload = ''
    for (const client of lobbyClients) {
      if (client.readyState !== WebSocket.OPEN) { lobbyClients.delete(client); continue }
      if (!payload) payload = JSON.stringify(lobbySnapshot())
      try { client.send(payload) } catch { lobbyClients.delete(client); try { client.terminate() } catch {} }
    }
  }

  function handleLobby(ws: WebSocket) {
    if (lobbyClients.size >= LOBBY_MAX_CLIENTS) { try { ws.close() } catch {} return }
    lobbyClients.add(ws)
    try { ws.send(JSON.stringify(lobbySnapshot())) } catch {}
    let lastPingAt = 0
    ws.on('message', (raw) => {
      const data = Buffer.isBuffer(raw) ? raw : Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw)
      if (data.length > 1024) { try { ws.close() } catch {} ; return }
      try {
        const message: any = JSON.parse(data.toString())
        if (message?.t === 'ping' && ws.readyState === WebSocket.OPEN) {
          const now = Date.now()
          if (now - lastPingAt < 1000) return
          lastPingAt = now
          ws.send(JSON.stringify({ t: 'pong', at: now }))
        }
      } catch { try { ws.close() } catch {} }
    })
    ws.on('close', () => lobbyClients.delete(ws))
    ws.on('error', () => lobbyClients.delete(ws))
  }

  function handleSocket(path: string, req: IncomingMessage, ws: WebSocket) {
    aliveClients.add(ws)
    ws.on('pong', () => aliveClients.add(ws))
    ws.on('close', () => aliveClients.delete(ws))
    ws.on('error', () => { aliveClients.delete(ws); ws.terminate() })
    if (path === '/__lobby') {
      handleLobby(ws)
      return
    }
    if (path === '/__bt') {
      handleBt(req, ws)
      return
    }
    if (path === '/__play') {
      handlePlay(req, ws)
      return
    }
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const host = url.searchParams.get('host') ?? ''
    const port = Number(url.searchParams.get('port') ?? 0)
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return ws.close()
    const tcp = url.searchParams.get('tls') === '1' ? tlsConnect({ host, port, servername: host }) : tcpConnect({ host, port })
    proxySockets.add(tcp)
    tcp.once('close', () => proxySockets.delete(tcp))
    tcp.once('connect', () => { if (ws.readyState === WebSocket.OPEN) ws.send('ok') })
    tcp.on('data', data => { if (ws.readyState === WebSocket.OPEN) ws.send(data) })
    tcp.on('error', () => ws.close())
    ws.on('message', (data, binary) => { if (binary) tcp.write(data as Buffer); else if (data.toString() === 'shut') tcp.end() })
    ws.on('close', () => tcp.destroy())
  }

  return {
    handleUpgrade,
    close() {
      clearInterval(heartbeat)
      for (const client of wss.clients) client.terminate()
      for (const socket of proxySockets) socket.destroy()
      proxySockets.clear()
      lobbyClients.clear()
      rooms.clear()
      links.clear()
      nextLink = 0
      return new Promise<void>((resolve, reject) => {
        wss.close(error => error ? reject(error) : resolve())
      })
    },
  }
}
