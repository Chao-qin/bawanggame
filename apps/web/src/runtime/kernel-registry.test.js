import assert from 'node:assert/strict'
import test from 'node:test'
import { compareKernelVersions, createKernelLifecycle, createKernelRegistry, kernelSupportsHost, validateKernelManifest } from './kernel-registry.js'

const manifest = (over = {}) => ({
  id: 'ruffle', label: 'Flash', engine: 'ruffle', runtime: 'flash', version: '0.8.0',
  license: { name: 'MIT', url: 'https://example.test/license' },
  assets: [{ type: 'wasm', url: '/ruffle.wasm', sha256: 'ABCD', bytes: 10, version: '0.8.0' }],
  hosts: { browser: 'supported', gecko: 'supported', ios: 'probe' },
  capabilities: { saveRam: true, audio: true },
  limits: { bootBudgetMs: 2500 },
  ...over,
})

test('normalises a manifest and rejects missing identity', () => {
  const value = validateKernelManifest(manifest())
  assert.equal(value.id, 'ruffle')
  assert.equal(value.assets[0].sha256, 'abcd')
  assert.equal(value.hosts.ios, 'probe')
  assert.equal(value.hosts.unknown, undefined)
  assert.equal(value.limits.bootBudgetMs, 2500)
  assert.throws(() => validateKernelManifest({ version: '1' }), /缺少 id/)
  assert.throws(() => validateKernelManifest({ id: 'x' }), /缺少版本/)
})

test('host support distinguishes supported, probe and unsupported', () => {
  assert.equal(kernelSupportsHost(manifest(), 'browser'), true)
  assert.equal(kernelSupportsHost(manifest(), 'gecko'), true)
  assert.equal(kernelSupportsHost(manifest(), 'ios'), false)
})

test('registry selects the newest compatible kernel and can include probes', () => {
  const registry = createKernelRegistry([
    manifest({ version: '0.8.0' }),
    manifest({ version: '0.9.0', hosts: { browser: 'unsupported', gecko: 'supported', ios: 'probe' } }),
    manifest({ id: 'vmrp', runtime: 'mrp', version: '1.2.0', hosts: { browser: 'supported' } }),
  ])
  assert.equal(registry.list({ runtime: 'flash', host: 'browser' }).length, 1)
  assert.equal(registry.select({ runtime: 'flash', host: 'browser' }).version, '0.8.0')
  assert.equal(registry.select({ runtime: 'flash', host: 'gecko' }).version, '0.9.0')
  assert.equal(registry.select({ runtime: 'flash', host: 'ios' }), null)
  assert.equal(registry.select({ runtime: 'flash', host: 'ios', allowProbe: true }).version, '0.9.0')
  assert.equal(registry.get('vmrp').runtime, 'mrp')
})

test('version comparison is numeric and tolerates suffixes', () => {
  assert.ok(compareKernelVersions('0.10.0', '0.9.0') > 0)
  assert.equal(compareKernelVersions('1.2', '1.2.0'), 0)
  assert.ok(compareKernelVersions('2.0.0-beta', '2.0.0') === 0)
})

test('lifecycle boots, runs, pauses, flushes and destroys in order', async () => {
  const calls = []
  const life = createKernelLifecycle(manifest(), {
    load: async (kernel) => { calls.push(`load:${kernel.id}`) },
    flush: async () => { calls.push('flush') },
    destroy: async () => { calls.push('destroy') },
  })
  assert.equal(life.state(), 'idle')
  await life.boot()
  assert.equal(life.state(), 'ready')
  life.run().pause()
  assert.equal(life.state(), 'paused')
  await life.flush()
  await life.destroy()
  assert.equal(life.state(), 'destroyed')
  assert.deepEqual(calls, ['load:ruffle', 'flush', 'destroy'])
})

test('a failed boot reports once and keeps the error', async () => {
  const reports = []
  const life = createKernelLifecycle(manifest(), { load: async () => { throw new Error('wasm missing') }, report: (event) => reports.push(event) })
  await life.boot()
  assert.equal(life.state(), 'failed')
  assert.equal(life.error(), 'wasm missing')
  assert.equal(reports.length, 1)
  assert.match(reports[0].message, /wasm missing/)
})