import test from 'node:test'
import assert from 'node:assert/strict'
import { readBlob, withIdleWatch } from './idle.js'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('a download lasts as long as data keeps coming', async () => {
  let sent = 0
  const stream = new ReadableStream({ async pull(controller) { await wait(100); if (sent++ < 8) controller.enqueue(new Uint8Array([1])); else controller.close() } })
  const blob = await withIdleWatch((watch) => readBlob(new Response(stream), watch), 500)
  assert.equal(blob.size, 8)
})

test('one that stands still is given up, whether or not it can be aborted', async () => {
  await assert.rejects(withIdleWatch(() => new Promise(() => {}), 30), /下载超时/)
  let aborted = false
  await assert.rejects(withIdleWatch(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new Error('AbortError')) })), 30), /下载超时|AbortError/)
  assert.equal(aborted, true)
})

test('its own failure is passed on', async () => {
  await assert.rejects(withIdleWatch(async () => { throw new Error('HTTP 404') }, 1000), /HTTP 404/)
})
