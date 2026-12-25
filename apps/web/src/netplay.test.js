import assert from 'node:assert/strict'
import test from 'node:test'
import { flashPlayUrl, netplayUrl, readNetplayMessage, readPlayMessage, roomCode } from './netplay.js'

const location = { protocol: 'http:', host: '127.0.0.1:8108' }

test('netplay URLs carry the room, password and mode to /__bt', () => {
  const url = new URL(netplayUrl({ mode: 'join', room: 'volk-12', pass: '1234', name: 'Player1', location }))
  assert.equal(url.pathname, '/__bt')
  assert.equal(url.searchParams.get('mode'), 'join')
  assert.equal(url.searchParams.get('room'), 'volk-12')
  assert.equal(url.searchParams.get('pass'), '1234')
  assert.equal(url.searchParams.get('name'), 'Player1')
  assert.match(netplayUrl({ mode: 'near', location }), /^ws:\/\/127\.0\.0\.1:8108\/__bt\?/)
  assert.match(netplayUrl({ mode: 'create', location: { protocol: 'https:', host: 'x' } }), /^wss:\/\/x\/__bt\?/)
})

test('room codes stay short and readable', () => {
  assert.equal(roomCode(() => 0), 'volk-10')
  assert.equal(roomCode(() => 0.999), 'sova-99')
  assert.match(roomCode(), /^[a-z]+-\d{2}$/)
})

test('room messages normalise to ready, peers and errors', () => {
  assert.deepEqual(readNetplayMessage('{"t":"hi","addr":"A1","name":"P","net":"auto"}'), { type: 'ready', addr: 'A1', name: 'P', net: 'auto' })
  assert.deepEqual(readNetplayMessage('{"t":"peers","n":2,"list":["A","B"]}'), { type: 'peers', count: 2, list: ['A', 'B'] })
  assert.deepEqual(readNetplayMessage('{"t":"peers","n":2,"list":["A","B"],"names":{"A":"阿潮","B":"小满"}}'),
    { type: 'peers', count: 2, list: ['A', 'B'], names: { A: '阿潮', B: '小满' } })
  assert.equal(readNetplayMessage('{"t":"err","msg":"notfound"}').message, '房间不存在，或密码不对')
  assert.equal(readNetplayMessage('{"t":"err","msg":"pass"}').message, '密码不对，请重新输入')
  assert.equal(readNetplayMessage('{"t":"err","msg":"exists"}').message, '这个房间名已被占用，换一个再试')
  assert.equal(readNetplayMessage('not json'), null)
})

test('Flash play URLs stay on /__play and carry the join room', () => {
  const create = new URL(flashPlayUrl({ mode: 'create', name: 'Host', location }))
  assert.equal(create.pathname, '/__play')
  assert.equal(create.searchParams.get('mode'), 'create')
  assert.equal(create.searchParams.get('name'), 'Host')
  assert.equal(create.searchParams.get('room'), null)
  const join = new URL(flashPlayUrl({ mode: 'join', room: 'abc234', name: 'Guest', location }))
  assert.equal(join.searchParams.get('room'), 'abc234')
  assert.match(flashPlayUrl({ mode: 'create', location: { protocol: 'https:', host: 'x' } }), /^wss:\/\/x\/__play\?/)
})

test('Flash play messages normalise host/guest, join requests and refusals', () => {
  assert.deepEqual(readPlayMessage('{"t":"hi","id":"1","role":"host","room":"abc234","gameId":"g"}'), { type: 'ready', id: '1', role: 'host', room: 'abc234', gameId: 'g' })
  assert.deepEqual(readPlayMessage('{"t":"peers","n":2,"list":[{"id":"1","name":"H","role":"host"},{"id":"2","name":"G","role":"guest"}]}'), {
    type: 'peers', count: 2, list: [{ id: '1', name: 'H', role: 'host' }, { id: '2', name: 'G', role: 'guest' }],
  })
  assert.deepEqual(readPlayMessage('{"t":"probe","mode":"frames"}'), { type: 'probe', mode: 'frames' })
  assert.deepEqual(readPlayMessage('{"t":"probe","mode":"stream"}'), { type: 'probe', mode: 'stream' })
  assert.deepEqual(readPlayMessage('{"t":"pointer","from":"g","action":"down","x":0.25,"y":0.5}'), { type: 'pointer', from: 'g', action: 'down', x: 0.25, y: 0.5 })
  assert.equal(readPlayMessage('{"t":"pointer","from":"g","action":"press","x":0.25,"y":0.5}'), null)
  assert.deepEqual(readPlayMessage('{"t":"joinreq","id":"2","name":"G"}'), { type: 'joinreq', id: '2', name: 'G' })
  assert.deepEqual(readPlayMessage('{"t":"joinreq","id":"2","name":"G","cancel":true}'), { type: 'joinreq', id: '2', name: 'G', cancel: true })
  assert.deepEqual(readPlayMessage('{"t":"wait"}'), { type: 'wait' })
  assert.deepEqual(readPlayMessage('{"t":"wait","game":{"file":"a.nes","name":"A","system":"nes"}}'), {
    type: 'wait', game: { kind: 'libretro', file: 'a.nes', name: 'A', local: false, system: 'nes', tab: 'nes', sha256: '' },
  })
  assert.deepEqual(readPlayMessage('{"t":"launch"}'), { type: 'launch' })
  assert.deepEqual(readPlayMessage('{"t":"key","from":"g1","action":"down","code":"KeyX"}'), { type: 'key', from: 'g1', action: 'down', code: 'KeyX' })
  assert.equal(readPlayMessage('{"t":"key","action":"press","code":"KeyX"}'), null)
  assert.equal(readPlayMessage('{"t":"key","action":"down","code":""}'), null)
  assert.equal(readPlayMessage('{"t":"key","action":"down","code":"' + 'x'.repeat(41) + '"}'), null)
  assert.equal(readPlayMessage('{"t":"err","msg":"kicked"}').message, '你已被房主移出房间')
  assert.equal(readPlayMessage('{"t":"err","msg":"full"}').message, '房间已满（房主加 3 位客人）')
  assert.equal(readPlayMessage('{"t":"err","msg":"mismatch"}').message, '游戏内容或版本不一致，无法联机')
  assert.equal(readPlayMessage('{"t":"err","msg":"notframes"}').message, '这个房间的加入方式不同，请返回联机大厅重新输入房间号')
  assert.equal(readPlayMessage('{"t":"err","msg":"isframes"}').message, '这个房间的加入方式不同，请返回联机大厅重新输入房间号')
  assert.equal(readPlayMessage('{"t":"err","msg":"started"}').message, '联机已经开始，暂时不能加入')
  assert.deepEqual(readPlayMessage('{"t":"hi","id":"1","role":"host","room":"abc234","gameId":"g","mode":"frames"}'),
    { type: 'ready', id: '1', role: 'host', room: 'abc234', gameId: 'g', mode: 'frames' })
  assert.deepEqual(readPlayMessage('{"t":"hi","id":"2","role":"guest","room":"abc234","mode":"frames","game":{"file":"a.nes","name":"A","local":true,"system":"nes","sha256":"' + 'a'.repeat(64) + '"}}'), {
    type: 'ready', id: '2', role: 'guest', room: 'abc234', gameId: '', mode: 'frames',
    game: { kind: 'libretro', file: 'a.nes', name: 'A', local: true, system: 'nes', tab: 'nes', sha256: 'a'.repeat(64) },
  })
  assert.deepEqual(readPlayMessage('{"t":"sync-ready","list":["1","2"]}'), { type: 'sync-ready', list: ['1', '2'] })
  assert.deepEqual(readPlayMessage('{"t":"sync-start"}'), { type: 'sync-start' })
  assert.deepEqual(readPlayMessage('{"t":"input","from":"g","tick":5,"mask":3,"round":1}'), { type: 'input', from: 'g', tick: 5, mask: 3, round: 1 })
  assert.deepEqual(readPlayMessage('{"t":"hash","from":"g","tick":30,"hash":"abcd","len":10,"round":1}'), { type: 'hash', from: 'g', tick: 30, hash: 'abcd', len: 10, round: 1 })
  assert.deepEqual(readPlayMessage('{"t":"resync","from":"h","tick":30,"round":2}'), { type: 'resync', from: 'h', tick: 30, round: 2 })
  assert.deepEqual(readPlayMessage('{"t":"desync","from":"g","tick":5,"round":2}'), { type: 'desync', from: 'g', tick: 5, round: 2 })
  assert.deepEqual(readPlayMessage('{"t":"desync","from":"g","tick":5}'), { type: 'desync', from: 'g', tick: 5, round: 0 })
  assert.equal(readPlayMessage('{"t":"desync","from":"g","tick":5,"round":-1}'), null)
  assert.deepEqual(readPlayMessage('{"t":"sync-abort","msg":"peer-left"}'), { type: 'sync-abort', reason: 'peer-left' })
  assert.equal(readPlayMessage('{"t":"input","from":"g","tick":5,"mask":99999}'), null)
  assert.equal(readPlayMessage('{"t":"hash","from":"g","tick":30,"hash":"xyz","len":10,"round":1}'), null)
  assert.equal(readPlayMessage('not json'), null)
})