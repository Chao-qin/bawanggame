import assert from 'node:assert/strict'
import test from 'node:test'
import { createKernelRegistry } from './kernel-registry.js'
import { KERNEL_MANIFESTS, KERNEL_MANIFEST_LIST } from './kernel-manifests.js'

test('the three shipped engines register with host and save capabilities', () => {
  const registry = createKernelRegistry(KERNEL_MANIFEST_LIST)
  assert.equal(registry.select({ runtime: 'j2me', host: 'browser' }).id, 'pluotsorbet')
  assert.equal(registry.select({ runtime: 'flash', host: 'gecko' }).id, 'ruffle')
  assert.equal(registry.select({ runtime: 'mrp', host: 'browser' }).id, 'vmrp')
  assert.equal(registry.select({ runtime: 'mrp', host: 'ios' }), null)
  assert.equal(KERNEL_MANIFESTS.flash.capabilities.netplay, false)
  assert.equal(KERNEL_MANIFESTS.j2me.capabilities.netplay, true)
})