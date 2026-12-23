import { serviceSocketUrl } from './service-origin.js'

// The lobby directory (/__lobby) is a read-only WebSocket: the server pushes the list of public, not-full rooms
// whenever one opens, fills, empties or closes. It never carries passwords, addresses or room tokens.
export const LOBBY_FILTERS = ['all', 'bt', 'stream']
export const LOBBY_MODE_LABEL = Object.freeze({ bt: 'Java 蓝牙', stream: '共享控制' })

export function lobbyUrl(location = globalThis.location) {
  return serviceSocketUrl('/__lobby', '', location)
}

const text = (value, max = 24) => String(value ?? '').trim().slice(0, max)

function normalizePlayer(player) {
  if (typeof player === 'string') {
    const name = text(player)
    return name ? { name, role: 'player' } : null
  }
  if (!player || typeof player !== 'object') return null
  const name = text(player.name)
  if (!name) return null
  const role = player.role === 'host' || player.role === 'guest' ? player.role : 'player'
  return { name, role }
}

function normalizeRoom(room) {
  if (!room || typeof room !== 'object') return null
  const mode = room.mode === 'bt' || room.mode === 'stream' ? room.mode : null
  const id = text(room.id, 64)
  if (!mode || !id) return null
  const modeMax = mode === 'bt' ? 8 : 4
  const max = Math.max(2, Math.min(modeMax, Number(room.max) || modeMax))
  const players = (Array.isArray(room.players) ? room.players : []).map(normalizePlayer).filter(Boolean).slice(0, max)
  const count = Math.max(players.length, Math.min(max, Math.max(0, Number(room.count) || 0)))
  return {
    key: `${mode}:${id}`,
    id,
    mode,
    max,
    count,
    players,
    game: text(room.game, 120),
    net: room.net === 'turn' ? 'turn' : room.net === 'auto' ? 'auto' : '',
    pending: Math.max(0, Math.min(8, Number(room.pending) || 0)),
    createdAt: Math.max(0, Number(room.createdAt) || 0),
  }
}

export function readLobbyMessage(message) {
  let value
  try { value = typeof message === 'string' ? JSON.parse(message) : message } catch { return null }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (value.t === 'pong') return { type: 'pong', at: Number(value.at) || 0 }
  if (value.t !== 'lobby') return null
  const rooms = (Array.isArray(value.rooms) ? value.rooms : []).map(normalizeRoom).filter(Boolean).slice(0, 100)
  return { type: 'lobby', rooms, counts: lobbyStats(rooms), at: Number(value.at) || 0 }
}

export function lobbyStats(rooms) {
  const list = Array.isArray(rooms) ? rooms : []
  return {
    rooms: list.length,
    players: list.reduce((sum, room) => sum + room.count, 0),
    bt: list.filter((room) => room.mode === 'bt').length,
    stream: list.filter((room) => room.mode === 'stream').length,
    openSeats: list.reduce((sum, room) => sum + Math.max(0, room.max - room.count), 0),
  }
}

export function filterLobbyRooms(rooms, filter = 'all') {
  if (filter !== 'bt' && filter !== 'stream') return rooms
  return rooms.filter((room) => room.mode === filter)
}

export const LOBBY_SORTS = ['match', 'new', 'seats']
export const LOBBY_SORT_LABEL = Object.freeze({ match: '推荐', new: '最新', seats: '空位多' })

const searchable = (value) => String(value || '').toLocaleLowerCase().replace(/\s+/g, ' ').trim()

function roomSearchText(room) {
  return searchable([
    room.id, lobbyRoomGameName(room.game), LOBBY_MODE_LABEL[room.mode],
    room.mode === 'stream' ? 'flash 共享 stream' : 'java 蓝牙 bt',
    ...room.players.map((player) => player.name),
  ].join(' '))
}

export function roomMatchesQuery(room, query) {
  const tokens = searchable(query).split(' ').filter(Boolean)
  if (!tokens.length) return true
  const haystack = roomSearchText(room)
  return tokens.every((token) => haystack.includes(token))
}

export const lobbyOpenSeats = (room) => Math.max(0, Number(room.max || 0) - Number(room.count || 0))

/** Quick-match ranking: fuller rooms first (closer to a game starting), then bigger rooms, then newer rooms. */
export function lobbyMatchScore(room) {
  const max = Math.max(1, Number(room.max) || 1)
  const count = Math.max(0, Math.min(max, Number(room.count) || 0))
  return (count / max) * 100 + count * 2 + (room.mode === 'stream' ? 0.5 : 0) - lobbyOpenSeats(room) * 0.01
}

export function searchLobbyRooms(rooms, { mode = 'all', query = '', sort = 'match' } = {}) {
  const list = (rooms || []).filter((room) => (mode !== 'bt' && mode !== 'stream' ? true : room.mode === mode) && roomMatchesQuery(room, query))
  if (sort === 'new') return list.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
  if (sort === 'seats') return list.sort((a, b) => lobbyOpenSeats(b) - lobbyOpenSeats(a) || b.count - a.count || a.id.localeCompare(b.id))
  return list.sort((a, b) => lobbyMatchScore(b) - lobbyMatchScore(a) || b.createdAt - a.createdAt || a.id.localeCompare(b.id))
}

/** The best public room for a quick match, or null when nothing matches the preference. */
export function bestLobbyMatch(rooms, { mode = 'all', query = '' } = {}) {
  return searchLobbyRooms(rooms, { mode, query, sort: 'match' })[0] || null
}

/** A readable game name for a stream room: the server's game id is usually a catalogue file name. */
export function lobbyRoomGameName(game) {
  const base = String(game || '').split(/[\\/]/).pop() || ''
  const stem = base.replace(/\.[a-z0-9]{1,5}$/i, '')
  return stem || base || ''
}

export function lobbyRoomSubtitle(room) {
  if (room.mode === 'stream') {
    const game = lobbyRoomGameName(room.game)
    return game ? `${game} · 房主共享画面` : '房主共享画面，客人按键操作'
  }
  return room.net === 'turn' ? 'Java 蓝牙 · TURN 中继' : 'Java 蓝牙 · 各自运行游戏'
}
