import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bestLobbyMatch, buildHubGames, filterHubGames, filterHubRooms, filterLobbyRooms, hubGameForRoom, hubPlatformOf, lobbyRoomGameName,
  lobbyRoomSubtitle, lobbyStats, lobbyUrl, readLobbyMessage, roomGameMatches, roomMatchesQuery, roomsForHubGame, searchHubGameCatalog,
  searchLobbyRooms,
} from './netplay-lobby.js'

test('the lobby directory URL stays on /__lobby over ws / wss', () => {
  assert.equal(lobbyUrl({ protocol: 'http:', host: '127.0.0.1:5173' }), 'ws://127.0.0.1:5173/__lobby?')
  assert.equal(lobbyUrl({ protocol: 'https:', host: 'bawanggame.asia' }), 'wss://bawanggame.asia/__lobby?')
})

test('lobby messages normalize rooms, seats and public counts; malformed entries are dropped', () => {
  const message = readLobbyMessage(JSON.stringify({
    t: 'lobby', at: 123,
    rooms: [
      { mode: 'bt', id: ' volk-12 ', count: 2, max: 8, net: 'turn', players: [{ name: ' Host ' }, { name: 'Player2' }] },
      { mode: 'stream', id: 'abc234', count: 1, max: 4, game: 'games/demo.swf', gameName: '  Demo Game  ', pending: 2, players: [{ name: 'Host', role: 'host' }] },
      { mode: 'near', id: 'hidden' }, null, { mode: 'bt', id: '' }, { mode: 'stream', id: 'x', max: 99, count: 99 },
    ],
  }))
  assert.equal(message.type, 'lobby')
  assert.equal(message.at, 123)
  assert.equal(message.rooms.length, 3)
  const [bt, stream, capped] = message.rooms
  assert.deepEqual([bt.id, bt.mode, bt.count, bt.max, bt.net], ['volk-12', 'bt', 2, 8, 'turn'])
  assert.deepEqual(bt.players, [{ name: 'Host', role: 'player' }, { name: 'Player2', role: 'player' }])
  assert.deepEqual([stream.id, stream.game, stream.gameName, stream.pending, stream.players[0].role], ['abc234', 'games/demo.swf', 'Demo Game', 2, 'host'])
  assert.deepEqual([capped.max, capped.count], [4, 4], 'room capacities are clamped to the mode limit')
  assert.equal(bt.createdAt, 0, 'rooms without a timestamp still normalize')
  assert.deepEqual(message.counts, { rooms: 3, players: 2 + 1 + 4, bt: 1, stream: 2, openSeats: 6 + 3 + 0 })
})

test('lobby filters, stats and room labels stay stable for both modes', () => {
  const rooms = [
    { id: 'a', mode: 'bt', count: 2, max: 8, net: 'auto', game: '' },
    { id: 'b', mode: 'stream', count: 3, max: 4, net: '', game: 'demo.swf' },
  ]
  assert.equal(filterLobbyRooms(rooms, 'all').length, 2)
  assert.deepEqual(filterLobbyRooms(rooms, 'bt').map((room) => room.id), ['a'])
  assert.deepEqual(filterLobbyRooms(rooms, 'stream').map((room) => room.id), ['b'])
  assert.deepEqual(lobbyStats(rooms), { rooms: 2, players: 5, bt: 1, stream: 1, openSeats: 7 })
  assert.equal(lobbyRoomGameName('games/demo.swf'), 'demo')
  assert.match(lobbyRoomSubtitle(rooms[0]), /Java 蓝牙/)
  assert.match(lobbyRoomSubtitle(rooms[1]), /demo/)
  assert.equal(readLobbyMessage({ t: 'pong', at: 5 }).type, 'pong')
  assert.equal(readLobbyMessage('not json'), null)
  assert.equal(readLobbyMessage({ t: 'other' }), null)
})

test('quick match ranks fuller rooms, filters by mode and searches room, game, player and platform words', () => {
  const rooms = [
    { key: 'bt:volk-12', id: 'volk-12', mode: 'bt', count: 2, max: 8, createdAt: 100, game: '', net: 'auto', pending: 0,
      players: [{ name: '阿潮', role: 'player' }, { name: '小满', role: 'player' }] },
    { key: 'stream:abc234', id: 'abc234', mode: 'stream', count: 3, max: 4, createdAt: 200, game: 'games/demo.swf', net: '', pending: 0,
      players: [{ name: 'Host', role: 'host' }] },
    { key: 'bt:lisa-20', id: 'lisa-20', mode: 'bt', count: 1, max: 8, createdAt: 300, game: '', net: 'auto', pending: 0,
      players: [{ name: '小满', role: 'player' }] },
  ]
  assert.equal(bestLobbyMatch(rooms).id, 'abc234', '3/4 is fuller than 1/4 and 2/8')
  assert.equal(bestLobbyMatch(rooms, { mode: 'bt' }).id, 'volk-12')
  assert.equal(bestLobbyMatch(rooms, { mode: 'stream' }).id, 'abc234')
  assert.equal(bestLobbyMatch(rooms, { mode: 'stream', query: '不存在' }), null)
  assert.equal(roomMatchesQuery(rooms[0], '阿潮'), true)
  assert.equal(roomMatchesQuery(rooms[0], 'java 阿潮'), true)
  assert.equal(roomMatchesQuery(rooms[1], 'flash demo'), true)
  assert.equal(roomMatchesQuery(rooms[1], '黄金矿工'), false)
  assert.deepEqual(searchLobbyRooms(rooms, { query: '小满' }).map((room) => room.id).sort(), ['lisa-20', 'volk-12'])
  assert.deepEqual(searchLobbyRooms(rooms, { sort: 'new' }).map((room) => room.id), ['lisa-20', 'abc234', 'volk-12'])
  assert.deepEqual(searchLobbyRooms(rooms, { sort: 'seats' }).map((room) => room.id), ['lisa-20', 'volk-12', 'abc234'])
  assert.deepEqual(searchLobbyRooms(rooms, { mode: 'bt', query: '小满' }).map((room) => room.id), ['volk-12', 'lisa-20'])
})

test('hub games combine bundled Flash, local and libretro catalogues with one identity per game', () => {
  const games = buildHubGames({
    flash: [
      { kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', vendor: '内置', desc: '挖矿', iconUrl: '/flash-icons/gold-miner.svg' },
      { kind: 'flash', file: 'fruit.swf', name: 'Fruit Madness', vendor: '内置', desc: '切水果' },
    ],
    localFlash: [
      { kind: 'flash', file: 'rec-1', name: '黄金矿工', local: true },
      { kind: 'flash', file: 'rec-2', name: '本机小游戏', local: true },
    ],
    libretro: [
      { kind: 'libretro', file: 'mario.nes', name: '超级马里奥', system: 'nes', core: 'fceumm', desc: '闯关' },
      { kind: 'libretro', file: 'tetris.gbc', name: '俄罗斯方块', system: 'gbc', core: 'mgba', desc: '消行' },
    ],
    localRoms: [
      { kind: 'libretro', file: 'mario.nes', name: '超级马里奥', system: 'nes', local: true },
      { kind: 'libretro', file: 'zelda.gba', name: '塞尔达传说', system: 'gba', local: true },
    ],
  })
  assert.deepEqual(games.map((game) => [game.name, game.platform]), [
    ['黄金矿工', 'FLASH'], ['Fruit Madness', 'FLASH'], ['本机小游戏', 'FLASH'], ['超级马里奥', 'FC'], ['俄罗斯方块', 'GBC'], ['塞尔达传说', 'GBA'],
  ])
  assert.equal(hubPlatformOf({ kind: 'libretro', system: 'nes' }), 'FC')
  assert.equal(hubPlatformOf({ kind: 'libretro', system: 'unknown' }), '')
})

test('hub rooms match a game by file stem and filter by shared query and platform', () => {
  const games = buildHubGames({
    flash: [
      { kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', vendor: '内置' },
      { kind: 'flash', file: 'fruit.swf', name: 'Fruit Madness', vendor: '内置' },
    ],
    libretro: [{ kind: 'libretro', file: 'mario.nes', name: '超级马里奥', system: 'nes', desc: '闯关' }],
  })
  const [gold, fruit, mario] = games
  const rooms = [
    { id: 'a7k2m9', mode: 'stream', game: 'gold-miner.swf', count: 1, max: 4, host: 'K', players: [{ name: 'K', role: 'host' }], createdAt: 3 },
    { id: 'fruit8', mode: 'stream', game: 'fruit.swf', count: 2, max: 4, host: '小满', players: [{ name: '小满', role: 'host' }, { name: '阿树', role: 'guest' }], createdAt: 2 },
    { id: 'm3rio1', mode: 'stream', game: 'mario.nes', count: 3, max: 4, host: '老周', players: [{ name: '老周', role: 'host' }], createdAt: 1 },
    { id: 'legacy-bt', mode: 'bt', game: '', count: 1, max: 8, host: '旧房间', players: [], createdAt: 0 },
  ]
  assert.equal(roomGameMatches('games/gold-miner.swf', gold), true)
  assert.equal(roomGameMatches('gold-miner', gold), true)
  assert.equal(roomGameMatches('fruit.swf', gold), false)
  assert.deepEqual(roomsForHubGame(rooms, mario).map((room) => room.id), ['m3rio1'])
  assert.deepEqual(filterHubRooms(rooms, games, '').map((room) => room.id), ['a7k2m9', 'fruit8', 'm3rio1'])
  assert.deepEqual(filterHubRooms(rooms, games, '黄金').map((room) => room.id), ['a7k2m9'])
  assert.deepEqual(filterHubRooms(rooms, games, '老周').map((room) => room.id), ['m3rio1'])
  assert.deepEqual(filterHubRooms(rooms, games, 'fruit 阿树').map((room) => room.id), ['fruit8'])
  assert.deepEqual(filterHubGames(games, rooms, { platform: 'FLASH' }).map((game) => game.name), ['黄金矿工', 'Fruit Madness'])
  assert.deepEqual(filterHubGames(games, rooms, { platform: 'FC' }).map((game) => game.name), ['超级马里奥'])
  assert.deepEqual(filterHubGames(games, rooms, { query: 'm3rio1' }).map((game) => game.name), ['超级马里奥'])
  assert.deepEqual(filterHubGames(games, rooms, { query: '黄金', platform: 'FC' }).map((game) => game.name), ['黄金矿工'], 'search ignores the browse platform tab')
  assert.deepEqual(searchHubGameCatalog(games, 'fc').map((game) => game.name), ['超级马里奥'])
  const unknown = hubGameForRoom({ id: 'x1', game: 'games/demo.swf', mode: 'stream' }, games)
  assert.equal(unknown.name, 'demo')
  assert.equal(unknown.platform, 'FLASH')
  assert.equal(unknown.synthetic, true)
})


test('a local game room reports its display name instead of the opaque record id', () => {
  const localGame = { kind: 'flash', file: '550e8400-e29b-41d4-a716-446655440000', name: '本机小游戏', local: true }
  const games = buildHubGames({ localFlash: [localGame] })
  const room = readLobbyMessage({ t: 'lobby', rooms: [{
    mode: 'stream', id: 'loc123', count: 1, max: 4, game: localGame.file, gameName: '本机小游戏',
    players: [{ name: 'Host', role: 'host' }], createdAt: 5,
  }] }).rooms[0]
  assert.equal(room.gameName, '本机小游戏')
  assert.equal(hubGameForRoom(room, []).name, '本机小游戏', 'a guest without the local record still sees the name')
  assert.equal(hubGameForRoom(room, []).synthetic, true)
  assert.equal(hubGameForRoom(room, games).name, '本机小游戏')
  assert.deepEqual(filterHubRooms([room], [], '本机小游戏').map((item) => item.id), ['loc123'])
  assert.deepEqual(roomsForHubGame([room], localGame).map((item) => item.id), ['loc123'])
  const unnamed = readLobbyMessage({ t: 'lobby', rooms: [{ mode: 'stream', id: 'loc456', game: localGame.file }] }).rooms[0]
  assert.equal(hubGameForRoom(unnamed, []).name, '共享游戏', 'never expose the storage UUID as a game name')
})

test('same-name games on different platforms match only the compatible room file', () => {
  const games = buildHubGames({
    libretro: [
      { kind: 'libretro', file: 'tetris.nes', name: 'Tetris', system: 'nes', core: 'fceumm' },
      { kind: 'libretro', file: 'tetris.gb', name: 'Tetris', system: 'gb', core: 'gambatte' },
    ],
  })
  const [fc, gb] = games
  const fcRoom = { id: 'fcr111', mode: 'stream', game: 'tetris.nes', count: 1, max: 4, createdAt: 1 }
  const gbRoom = { id: 'gbr222', mode: 'stream', game: 'tetris.gb', count: 1, max: 4, createdAt: 2 }
  assert.equal(roomGameMatches('tetris.nes', gb), false)
  assert.equal(roomGameMatches('tetris.nes', fc), true)
  assert.equal(hubGameForRoom(fcRoom, games).platform, 'FC')
  assert.equal(hubGameForRoom(gbRoom, games).platform, 'GB')
  assert.deepEqual(roomsForHubGame([fcRoom, gbRoom], fc).map((room) => room.id), ['fcr111'])
  assert.deepEqual(roomsForHubGame([fcRoom, gbRoom], gb).map((room) => room.id), ['gbr222'])
  assert.deepEqual(filterHubGames(games, [fcRoom, gbRoom], { platform: 'FC' }).map((game) => game.file), ['tetris.nes'])
})
