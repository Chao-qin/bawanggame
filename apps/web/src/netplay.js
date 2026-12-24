import { serviceSocketUrl } from './service-origin.js'

// J2ME netplay lobby client. The data plane stays the existing /__bt WebSocket; this module only builds the lobby URL
// and normalizes the room messages so the page can show who is in the room.
export const NETPLAY_MODES = ['create', 'join', 'near']
export const NETPLAY_NETS = ['auto', 'p2p', 'turn']

export function netplayUrl({ mode = 'near', room = '', pass = '', name = '', net = 'auto', addr = '', location = globalThis.location } = {}) {
  const query = new URLSearchParams({ mode, name, net })
  if (room) query.set('room', room)
  if (pass) query.set('pass', pass)
  if (addr) query.set('addr', addr)
  return serviceSocketUrl('/__bt', query, location)
}

export function roomCode(random = Math.random) {
  const words = ['volk', 'lisa', 'sokol', 'kedr', 'rys', 'bars', 'los', 'orel', 'yozh', 'sova']
  const word = words[Math.floor(random() * words.length)]
  return `${word}-${String(Math.floor(random() * 90) + 10)}`
}

const NETPLAY_ERRORS = {
  notfound: '房间不存在，或密码不对',
  badpass: '密码不对，请重新输入',
  pass: '密码不对，请重新输入',
  taken: '这个房间名已被占用，换一个再试',
  exists: '这个房间名已被占用，换一个再试',
  full: '房间已满（最多 8 人）',
}

export function readNetplayMessage(message) {
  let value
  try { value = typeof message === 'string' ? JSON.parse(message) : message } catch { return null }
  if (!value || typeof value !== 'object') return null
  if (value.t === 'hi') return { type: 'ready', addr: value.addr, name: value.name, net: value.net }
  if (value.t === 'peers') {
    const names = value.names && typeof value.names === 'object' && !Array.isArray(value.names)
      ? Object.fromEntries(Object.entries(value.names).slice(0, 64).map(([addr, name]) => [String(addr), String(name).slice(0, 24)]))
      : null
    return {
      type: 'peers',
      count: Math.max(0, Number(value.n) || 0),
      list: Array.isArray(value.list) ? value.list.map(String) : [],
      ...(names ? { names } : {}),
    }
  }
  if (value.t === 'err') return { type: 'error', message: NETPLAY_ERRORS[value.msg] || '无法加入房间' }
  return { type: value.t || 'unknown' }
}

// Flash shared control (/__play). The host streams the game and approves who may send keys; this module only builds
// the signaling URL and normalizes server messages, the media/input data plane rides on the same socket later.
export function flashPlayUrl({ mode = 'create', room = '', name = '', location = globalThis.location } = {}) {
  const query = new URLSearchParams({ mode, name })
  if (room) query.set('room', room)
  return serviceSocketUrl('/__play', query, location)
}

const PLAY_ERRORS = {
  join: '房间不存在，或密码不对',
  mismatch: '游戏内容或版本不一致，无法联机',
  notframes: '这个房间的加入方式不同，请返回联机大厅重新输入房间号',
  isframes: '这个房间的加入方式不同，请返回联机大厅重新输入房间号',
  full: '房间已满（房主加 3 位客人）',
  rejected: '房主拒绝了这次加入',
  kicked: '你已被房主移出房间',
  started: '联机已经开始，暂时不能加入',
  closed: '房间已关闭',
  throttled: '请求过于频繁，稍后再试',
}

export function readRoomGame(value) {
  if (!value || typeof value !== 'object') return null
  const file = String(value.file || '').trim().slice(0, 120)
  const name = String(value.name || file).trim().slice(0, 60)
  const sha256 = /^[0-9a-f]{64}$/i.test(String(value.sha256 || '')) ? String(value.sha256).toLowerCase() : ''
  if (value.kind === 'flash') {
    if (!file || !name) return null
    const rawCode = String(value.storeCode || '').trim()
    const storeCode = /^[A-Za-z0-9-]{1,64}$/.test(rawCode) ? rawCode.toUpperCase() : ''
    return { kind: 'flash', file, name, local: value.local === true, system: '', tab: 'flash', sha256, storeCode }
  }
  const rawSystem = String(value.system || '').trim().toLowerCase()
  const system = ['nes', 'gb', 'gbc', 'gba'].includes(rawSystem) ? rawSystem : ''
  const rawTab = String(value.tab || '').trim().toLowerCase()
  const tab = ['nes', 'fc', 'gb', 'gbc', 'gba'].includes(rawTab) ? rawTab : (system || 'nes')
  if (!file || !name) return null
  return { kind: 'libretro', file, name, local: value.local === true, system, tab, sha256 }
}

/** Bounded shared-control input events for Flash frame-sync rooms. */
export function readFlashEvents(value) {
  if (!Array.isArray(value) || value.length > 32) return null
  const events = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    if (item.k === 'key') {
      const code = typeof item.c === 'string' ? item.c : ''
      if ((item.a !== 'down' && item.a !== 'up') || !/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(code)) return null
      events.push({ k: 'key', a: item.a, c: code })
      continue
    }
    if (item.k === 'pointer') {
      const x = Number(item.x)
      const y = Number(item.y)
      const id = Number(item.id)
      if (!['down', 'move', 'up', 'cancel'].includes(item.a)) return null
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null
      if (!Number.isInteger(id) || id < 0 || id > 64) return null
      events.push({ k: 'pointer', a: item.a, x, y, id })
      continue
    }
    return null
  }
  return events
}

export function readPlayMessage(message) {
  let value
  try { value = typeof message === 'string' ? JSON.parse(message) : message } catch { return null }
  if (!value || typeof value !== 'object') return null
  if (value.t === 'hi') {
    const game = readRoomGame(value.game)
    return { type: 'ready', id: String(value.id || ''), role: value.role === 'guest' ? 'guest' : 'host', room: String(value.room || ''), gameId: String(value.gameId || ''), ...(value.mode === 'frames' ? { mode: 'frames' } : {}), ...(game ? { game } : {}) }
  }
  if (value.t === 'peers') return { type: 'peers', count: Math.max(0, Number(value.n) || 0), list: Array.isArray(value.list) ? value.list.map((peer) => ({ id: String(peer?.id || ''), name: String(peer?.name || ''), role: peer?.role === 'host' ? 'host' : 'guest' })) : [] }
  if (value.t === 'joinreq') return { type: 'joinreq', id: String(value.id || ''), name: String(value.name || ''), ...(value.cancel === true ? { cancel: true } : {}) }
  if (value.t === 'wait') {
    const game = readRoomGame(value.game)
    return { type: 'wait', ...(game ? { game } : {}) }
  }
  if (value.t === 'launch') return { type: 'launch' }
  if (value.t === 'sig') return { type: 'signal', from: String(value.from || ''), payload: value.payload }
  if (value.t === 'probe') return { type: 'probe', mode: value.mode === 'frames' ? 'frames' : 'stream' }
  if (value.t === 'key') {
    if (value.action !== 'down' && value.action !== 'up') return null
    if (typeof value.code !== 'string' || !value.code || value.code.length > 40) return null
    return { type: 'key', from: String(value.from || ''), action: value.action, code: value.code }
  }
  if (value.t === 'pointer') {
    if (!['down', 'move', 'up', 'cancel'].includes(value.action)) return null
    const x = Number(value.x)
    const y = Number(value.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return { type: 'pointer', from: String(value.from || ''), action: value.action, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }
  }
  if (value.t === 'sync-ready') {
    const list = Array.isArray(value.list) ? value.list.map(String).filter(Boolean).slice(0, 16) : []
    return { type: 'sync-ready', list }
  }
  if (value.t === 'sync-start') return { type: 'sync-start' }
  if (value.t === 'input') {
    const tick = Number(value.tick)
    const round = value.round === undefined ? 0 : Number(value.round)
    if (!Number.isInteger(tick) || tick < 0 || !Number.isInteger(round) || round < 0) return null
    if (value.events !== undefined) {
      const events = readFlashEvents(value.events)
      if (!events) return null
      return { type: 'input', from: String(value.from || ''), tick, events, round }
    }
    const mask = Number(value.mask)
    if (!Number.isInteger(mask) || mask < 0 || mask > 0xffff) return null
    return { type: 'input', from: String(value.from || ''), tick, mask, round }
  }
  if (value.t === 'hash') {
    const tick = Number(value.tick)
    const len = Number(value.len)
    const round = value.round === undefined ? 0 : Number(value.round)
    if (!Number.isInteger(tick) || tick < 0 || !/^[0-9a-f]{1,80}$/i.test(String(value.hash || '')) || !Number.isInteger(len) || len < 0) return null
    if (!Number.isInteger(round) || round < 0) return null
    return { type: 'hash', from: String(value.from || ''), tick, hash: String(value.hash), len, round }
  }
  if (value.t === 'desync') {
    const tick = Number(value.tick)
    const round = value.round === undefined ? 0 : Number(value.round)
    if (!Number.isInteger(tick) || tick < 0 || !Number.isInteger(round) || round < 0) return null
    return { type: 'desync', from: String(value.from || ''), tick, round }
  }
  if (value.t === 'resync') {
    const tick = Number(value.tick)
    const round = Number(value.round)
    if (!Number.isInteger(tick) || tick < -1 || !Number.isInteger(round) || round < 0) return null
    return { type: 'resync', from: String(value.from || ''), tick, round }
  }
  if (value.t === 'sync-abort') return { type: 'sync-abort', reason: String(value.msg || '') }
  if (value.t === 'err') return { type: 'error', code: String(value.msg || ''), message: PLAY_ERRORS[value.msg] || '联机服务返回了一个错误' }
  return { type: value.t || 'unknown' }
}

/** One join form asks the server which room page a six-character code belongs to. It validates the password and room
 *  availability without creating a pending request, then the lobby opens the matching page. */
export function probePlayRoom({ room, pass = '', location = globalThis.location } = {}) {
  return new Promise((resolve, reject) => {
    let ws
    try {
      ws = new WebSocket(flashPlayUrl({ mode: 'join', room, name: '', location }))
    } catch {
      reject(new Error('无法打开联机连接。'))
      return
    }
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null; ws.close() } catch {}
      fn(value)
    }
    const timer = setTimeout(() => finish(reject, new Error('连接超时，请检查网络后重试。')), 10_000)
    ws.onopen = () => {
      try { ws.send(JSON.stringify({ t: 'auth', pass: String(pass || '').slice(0, 80), sync: { probe: true } })) } catch {
        finish(reject, new Error('无法加入房间，请重试。'))
      }
    }
    ws.onmessage = (event) => {
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'probe') finish(resolve, { mode: message.mode })
      else if (message.type === 'error') finish(reject, new Error(message.message))
    }
    ws.onerror = () => finish(reject, new Error('无法连接联机服务，请检查网络。'))
    ws.onclose = () => finish(reject, new Error('无法加入房间，请重试。'))
  })
}
