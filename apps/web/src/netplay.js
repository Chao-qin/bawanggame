// J2ME netplay lobby client. The data plane stays the existing /__bt WebSocket; this module only builds the lobby URL
// and normalizes the room messages so the page can show who is in the room.
export const NETPLAY_MODES = ['create', 'join', 'near']
export const NETPLAY_NETS = ['auto', 'p2p', 'turn']

export function netplayUrl({ mode = 'near', room = '', pass = '', name = '', net = 'auto', addr = '', location = globalThis.location } = {}) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const query = new URLSearchParams({ mode, name, net })
  if (room) query.set('room', room)
  if (pass) query.set('pass', pass)
  if (addr) query.set('addr', addr)
  return `${protocol}//${location.host}/__bt?${query}`
}

export function roomCode(random = Math.random) {
  const words = ['volk', 'lisa', 'sokol', 'kedr', 'rys', 'bars', 'los', 'orel', 'yozh', 'sova']
  const word = words[Math.floor(random() * words.length)]
  return `${word}-${String(Math.floor(random() * 90) + 10)}`
}

export function readNetplayMessage(message) {
  let value
  try { value = typeof message === 'string' ? JSON.parse(message) : message } catch { return null }
  if (!value || typeof value !== 'object') return null
  if (value.t === 'hi') return { type: 'ready', addr: value.addr, name: value.name, net: value.net }
  if (value.t === 'peers') return { type: 'peers', count: Math.max(0, Number(value.n) || 0), list: Array.isArray(value.list) ? value.list.map(String) : [] }
  if (value.t === 'err') return { type: 'error', message: value.msg === 'notfound' ? '房间不存在，或密码不对' : '无法加入房间' }
  return { type: value.t || 'unknown' }
}