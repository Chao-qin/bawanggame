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
    gameName: text(room.gameName, 60),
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
    room.id, lobbyRoomGameName(room.game), room.gameName, LOBBY_MODE_LABEL[room.mode],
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

/* ---------- Shared-control hub: games, rooms and search ---------- */
// The lobby only exposes shared-control rooms. The game shelf is built from the games that can use the in-game
// share panel: bundled/local Flash and the libretro console catalogue.
export const HUB_PLATFORMS = Object.freeze(['FLASH', 'FC', 'GB', 'GBC', 'GBA'])
export const HUB_PLATFORM_LABEL = Object.freeze({ all: '全部', FLASH: 'FLASH', FC: 'FC', GB: 'GB', GBC: 'GBC', GBA: 'GBA' })
const SYSTEM_PLATFORM = Object.freeze({ nes: 'FC', fc: 'FC', gb: 'GB', gbc: 'GBC', gba: 'GBA' })
const EXTENSION_PLATFORM = Object.freeze({ swf: 'FLASH', nes: 'FC', fds: 'FC', unf: 'FC', gb: 'GB', gbc: 'GBC', gba: 'GBA' })

const roomFile = (value) => String(value || '').split(/[\\/]/).pop().toLowerCase()
const roomStem = (value) => roomFile(value).replace(/\.[a-z0-9]{1,6}$/i, '')

export function hubPlatformOf(game) {
  if (!game) return ''
  if (game.kind === 'flash' || game.platform === 'FLASH') return 'FLASH'
  if (HUB_PLATFORMS.includes(game.platform)) return game.platform
  return SYSTEM_PLATFORM[String(game.system || '').toLowerCase()] || ''
}

/** Whether a room's game identity (the host game's file name) belongs to a catalogue game. Matching by basename
 *  first and only falling back to the file stem with a compatible platform avoids cross-platform name collisions. */
export function roomGameMatches(roomGame, game) {
  const target = roomFile(roomGame)
  if (!target || !game) return false
  const files = [game.file].filter(Boolean).map(roomFile)
  if (!files.length) return false
  if (files.includes(target)) return true
  const targetStem = roomStem(target)
  if (!targetStem) return false
  const ext = target.includes('.') ? target.split('.').pop() : ''
  const roomPlatform = EXTENSION_PLATFORM[ext] || ''
  const gamePlatform = hubPlatformOf(game)
  if (roomPlatform && gamePlatform && roomPlatform !== gamePlatform) return false
  return files.some((file) => roomStem(file) === targetStem)
}

const ROOM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The catalogue game behind one room, or a synthetic entry for a host running a game missing from the catalogue. */
export function hubGameForRoom(room, games = []) {
  const list = Array.isArray(games) ? games : []
  const target = roomFile(room?.game)
  const match = (target ? list.find((game) => roomFile(game?.file) === target) : null)
    || list.find((game) => roomGameMatches(room?.game, game))
  if (match) return match
  const stem = lobbyRoomGameName(room?.game)
  const explicit = text(room?.gameName, 60)
  // Local games use an opaque record id as their file; without a reported name, never show that id to guests.
  const name = explicit || (ROOM_UUID.test(stem) ? '共享游戏' : stem) || '共享游戏'
  const ext = target.includes('.') ? target.split('.').pop() : ''
  const platform = EXTENSION_PLATFORM[ext] || ''
  return {
    key: `room:${target || explicit || name}`,
    file: room?.game || '',
    name,
    platform,
    desc: '房主共享画面，朋友用自己的键盘操作。',
    tag: '共享游戏',
    iconUrl: null,
    local: false,
    game: null,
    synthetic: true,
  }
}

/** Build the de-duplicated game shelf from the bundled Flash, local and console catalogues. */
export function buildHubGames({ flash = [], localFlash = [], libretro = [], localRoms = [] } = {}) {
  const list = []
  const seen = new Set()
  const add = (entry) => {
    if (!entry.key || seen.has(entry.key)) return
    seen.add(entry.key)
    list.push(entry)
  }
  const seenFLASH = new Set()
  const addFlash = (game, local) => {
    const file = String(game?.file || '')
    const name = String(game?.name || file).trim()
    if (!file && !name) return
    const identity = `${local ? 'local' : 'bundled'}:${file || name}`
    if (seen.has(identity)) return
    const nameKey = name.toLocaleLowerCase()
    if (seenFLASH.has(nameKey)) return
    seenFLASH.add(nameKey)
    add({
      key: identity,
      file,
      name,
      platform: 'FLASH',
      desc: String(game?.desc || game?.vendor || 'Flash 游戏'),
      tag: String(game?.vendor || (local ? '本机 Flash' : 'Flash 游戏')),
      iconUrl: game?.iconUrl || null,
      local,
      game,
    })
  }
  for (const game of flash) addFlash(game, false)
  for (const game of localFlash) addFlash(game, true)

  const addRom = (game, local) => {
    const platform = hubPlatformOf(game)
    if (!platform) return
    const file = String(game?.file || '')
    const name = String(game?.name || file).trim()
    if (!file && !name) return
    const identity = `${local ? 'local' : 'server'}:${platform}:${file || name}`
    if (seen.has(identity)) return
    const nameKey = `${platform}:${name.toLocaleLowerCase()}`
    if (seenFLASH.has(nameKey)) return
    seenFLASH.add(nameKey)
    add({
      key: identity,
      file,
      name,
      platform,
      desc: String(game?.desc || '经典主机游戏'),
      tag: String(game?.vendor || '经典主机'),
      iconUrl: game?.iconUrl || null,
      local,
      game,
    })
  }
  for (const game of libretro) addRom(game, false)
  for (const game of localRoms) addRom(game, true)
  return list
}

export function roomsForHubGame(rooms, game) {
  return (Array.isArray(rooms) ? rooms : []).filter((room) => (!room.mode || room.mode === 'stream') && roomGameMatches(room.game, game))
}

const searchWords = (query) => String(query || '').toLocaleLowerCase().replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)

/** Lobby room list filtered by the shared search query (game, platform, host, player or room code). */
export function filterHubRooms(rooms, games = [], query = '') {
  const tokens = searchWords(query)
  const streamRooms = (Array.isArray(rooms) ? rooms : []).filter((room) => !room.mode || room.mode === 'stream')
  if (!tokens.length) return streamRooms
  return streamRooms.filter((room) => {
    const game = hubGameForRoom(room, games)
    const text = [
      room.id, room.game, room.gameName, game.name, game.platform, game.desc,
      ...(room.players || []).map((player) => player?.name || player),
    ].join(' ').toLocaleLowerCase()
    return tokens.every((token) => text.includes(token))
  })
}

/** Game shelf: platform tabs apply while browsing; typing a query searches every platform and puts live games first. */
export function filterHubGames(games, rooms = [], { query = '', platform = 'all' } = {}) {
  const tokens = searchWords(query)
  const searching = tokens.length > 0
  const list = (Array.isArray(games) ? games : [])
    .filter((game) => searching || platform === 'all' || game.platform === platform)
    .filter((game) => {
      if (!tokens.length) return true
      const live = roomsForHubGame(rooms, game)
      const text = [
        game.name, game.platform, game.desc, game.tag,
        ...live.flatMap((room) => [room.id, room.host, room.gameName, ...(room.players || []).map((player) => player?.name || player)]),
      ].join(' ').toLocaleLowerCase()
      return tokens.every((token) => text.includes(token))
    })
  if (searching) return list
  return list.sort((a, b) => Number(roomsForHubGame(rooms, b).length > 0) - Number(roomsForHubGame(rooms, a).length > 0))
}

/** Search inside the create-room game picker; independent of the lobby's platform tab. */
export function searchHubGameCatalog(games, query = '') {
  const tokens = searchWords(query)
  if (!tokens.length) return Array.isArray(games) ? games : []
  return (Array.isArray(games) ? games : []).filter((game) => {
    const text = [game.name, game.platform, game.desc, game.tag].join(' ').toLocaleLowerCase()
    return tokens.every((token) => text.includes(token))
  })
}
