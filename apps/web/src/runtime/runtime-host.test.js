import assert from 'node:assert/strict'
import test from 'node:test'
import { createRuntimeHost } from './runtime-host.js'

const manifest = {
  id: 'vmrp', version: '1.0.0', runtime: 'mrp', hosts: { browser: 'supported' },
  license: { name: 'GPLv3' }, capabilities: { audio: true },
}

test('the host composes boot, run, pause and flush across kernel, saves and input', async () => {
  const calls = []
  const input = { flush: () => calls.push('input.flush') }
  const saves = { flush: async () => calls.push('saves.flush') }
  const host = createRuntimeHost({
    manifest,
    input,
    saves,
    load: async () => calls.push('load'),
    flush: async () => calls.push('host.flush'),
    destroy: async () => calls.push('destroy'),
  })
  await host.boot()
  assert.equal(host.state(), 'ready')
  host.run()
  assert.equal(host.state(), 'running')
  host.pause()
  assert.equal(host.state(), 'paused')
  await host.flush()
  await host.destroy()
  assert.equal(host.state(), 'destroyed')
  assert.deepEqual(calls, ['load', 'saves.flush', 'input.flush', 'host.flush', 'input.flush', 'destroy'])
})

test('display boxes are chainable and readable', () => {
  const host = createRuntimeHost({ manifest, load: async () => {} })
  const box = { width: 1, height: 1 }
  assert.equal(host.setDisplay(box), host)
  assert.deepEqual(host.display(), box)
})