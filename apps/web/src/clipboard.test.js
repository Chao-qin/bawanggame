import assert from 'node:assert/strict'
import test from 'node:test'
import { canCopyDeferred, copyTextDeferred } from './clipboard.js'

function stubClipboard(write) {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const itemDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem')
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { write } }, configurable: true })
  globalThis.ClipboardItem = class ClipboardItem {
    constructor(data) { this.data = data }
  }
  return () => {
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
    else delete globalThis.navigator
    if (itemDescriptor) Object.defineProperty(globalThis, 'ClipboardItem', itemDescriptor)
    else delete globalThis.ClipboardItem
  }
}

test('deferred clipboard writes are unavailable without the browser API', async () => {
  assert.equal(canCopyDeferred(), false)
  assert.equal(await copyTextDeferred(Promise.resolve('https://example.test/s/ABC'), 'long'), null)
})

test('deferred clipboard writes put the resolved short text on the clipboard', async () => {
  const written = []
  const restore = stubClipboard(async (items) => { written.push(items[0]) })
  try {
    assert.equal(canCopyDeferred(), true)
    assert.equal(await copyTextDeferred(Promise.resolve('https://example.test/s/ABC'), 'long'), 'https://example.test/s/ABC')
    assert.equal(written.length, 1)
    assert.equal(await written[0].data['text/plain'], 'https://example.test/s/ABC')
  } finally {
    restore()
  }
})

test('a deferred write that resolves empty uses the long link instead', async () => {
  const written = []
  const restore = stubClipboard(async (items) => { written.push(items[0]) })
  try {
    assert.equal(await copyTextDeferred(Promise.resolve(''), 'https://example.test/#/play/j2me/a.jar'), 'https://example.test/#/play/j2me/a.jar')
    assert.equal(await written[0].data['text/plain'], 'https://example.test/#/play/j2me/a.jar')
  } finally {
    restore()
  }
})
