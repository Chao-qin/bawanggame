import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSwf } from './localFlash.js'

const swf = (signature, declared, ...body) => new Blob([new Uint8Array([...signature].map((char) => char.charCodeAt(0)).concat(6, declared & 255, declared >> 8, 0, 0, body))])

test('an uncompressed SWF is refused only when it was cut off', async () => {
  await validateSwf(swf('FWS', 12, 1, 2, 0, 0)) // as long as it says
  await validateSwf(swf('FWS', 900, 1, 2, 0x40, 0, 0, 0)) // says more, but is whole
  await validateSwf(swf('FWS', 9, 1, 2, 3, 4)) // says less
  await assert.rejects(validateSwf(swf('FWS', 900, 1, 2, 3, 4)), /不完整/)
  await assert.rejects(validateSwf(new Blob(['FWS'])), /不完整/)
})

test('the length of a compressed one says nothing about the file', async () => {
  await validateSwf(swf('CWS', 60000, 1, 2, 3))
  await validateSwf(swf('ZWS', 60000, 1, 2, 3))
  await assert.rejects(validateSwf(swf('XWS', 11, 1, 2, 3)), /不是有效/)
})
