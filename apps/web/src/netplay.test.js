import assert from 'node:assert/strict'
import test from 'node:test'
import { netplayUrl, readNetplayMessage, roomCode } from './netplay.js'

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
  assert.equal(readNetplayMessage('{"t":"err","msg":"notfound"}').message, '房间不存在，或密码不对')
  assert.equal(readNetplayMessage('not json'), null)
})