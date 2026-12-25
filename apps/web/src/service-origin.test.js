import assert from 'node:assert/strict'
import test from 'node:test'
import { serviceOrigin, serviceSocketUrl } from './service-origin.js'

test('web uses the same host, while the packaged app uses the site backend', () => {
  const site = new URL('https://example.test')
  const packaged = new URL('http://127.0.0.1:7090/?host=rn')
  assert.equal(serviceOrigin(site, 'https://backend.example.test'), '')
  assert.equal(serviceOrigin(packaged, 'https://backend.example.test/path'), 'https://backend.example.test')
  assert.equal(serviceOrigin(packaged, 'http://untrusted.example.test'), 'https://bawanggame.asia')
  assert.equal(serviceOrigin(packaged, 'http://127.0.0.1:8080'), 'http://127.0.0.1:8080')
  assert.equal(serviceSocketUrl('/__bt', 'mode=near', packaged), 'wss://bawanggame.asia/__bt?mode=near')
  assert.equal(serviceSocketUrl('/__play', 'mode=join', site), 'wss://example.test/__play?mode=join')
})
