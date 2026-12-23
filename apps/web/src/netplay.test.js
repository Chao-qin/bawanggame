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
  assert.deepEqual(readPlayMessage('{"t":"joinreq","id":"2","name":"G"}'), { type: 'joinreq', id: '2', name: 'G' })
  assert.deepEqual(readPlayMessage('{"t":"wait"}'), { type: 'wait' })
  assert.deepEqual(readPlayMessage('{"t":"key","from":"g1","action":"down","code":"KeyX"}'), { type: 'key', from: 'g1', action: 'down', code: 'KeyX' })
  assert.equal(readPlayMessage('{"t":"key","action":"press","code":"KeyX"}'), null)
  assert.equal(readPlayMessage('{"t":"key","action":"down","code":""}'), null)
  assert.equal(readPlayMessage('{"t":"key","action":"down","code":"' + 'x'.repeat(41) + '"}'), null)
  assert.equal(readPlayMessage('{"t":"err","msg":"kicked"}').message, '你已被房主移出房间')
  assert.equal(readPlayMessage('{"t":"err","msg":"full"}').message, '房间已满（房主加 3 位客人）')
  assert.equal(readPlayMessage('not json'), null)
})