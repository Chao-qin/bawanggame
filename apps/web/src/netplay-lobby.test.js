import assert from 'node:assert/strict'
import test from 'node:test'
import { bestLobbyMatch, filterLobbyRooms, lobbyRoomGameName, lobbyRoomSubtitle, lobbyStats, lobbyUrl, readLobbyMessage, roomMatchesQuery, searchLobbyRooms } from './netplay-lobby.js'

test('the lobby directory URL stays on /__lobby over ws / wss', () => {
  assert.equal(lobbyUrl({ protocol: 'http:', host: '127.0.0.1:5173' }), 'ws://127.0.0.1:5173/__lobby?')
  assert.equal(lobbyUrl({ protocol: 'https:', host: 'bawanggame.asia' }), 'wss://bawanggame.asia/__lobby?')
})

test('lobby messages normalize rooms, seats and public counts; malformed entries are dropped', () => {
  const message = readLobbyMessage(JSON.stringify({
    t: 'lobby', at: 123,
    rooms: [
      { mode: 'bt', id: ' volk-12 ', count: 2, max: 8, net: 'turn', players: [{ name: ' Host ' }, { name: 'Player2' }] },
      { mode: 'stream', id: 'abc234', count: 1, max: 4, game: 'games/demo.swf', pending: 2, players: [{ name: 'Host', role: 'host' }] },
      { mode: 'near', id: 'hidden' }, null, { mode: 'bt', id: '' }, { mode: 'stream', id: 'x', max: 99, count: 99 },
    ],
  }))
  assert.equal(message.type, 'lobby')
  assert.equal(message.at, 123)
  assert.equal(message.rooms.length, 3)
  const [bt, stream, capped] = message.rooms
  assert.deepEqual([bt.id, bt.mode, bt.count, bt.max, bt.net], ['volk-12', 'bt', 2, 8, 'turn'])
  assert.deepEqual(bt.players, [{ name: 'Host', role: 'player' }, { name: 'Player2', role: 'player' }])
  assert.deepEqual([stream.id, stream.game, stream.pending, stream.players[0].role], ['abc234', 'games/demo.swf', 2, 'host'])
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
