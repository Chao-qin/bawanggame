import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// ConnectionRegistry.run retries poll0 forever. Refusing a second waiter used to throw out of the native,
// which the runtime reported as a Java NullPointerException and the registry retried immediately. The
// generated bundle is checked too, so a source fix without a rebuild fails here.
const FILES = [
  new URL('./kernel/midp/midp.js', import.meta.url),
  new URL('./bld/main-all.js', import.meta.url),
]

test('a second push-registry poll takes over the waiter instead of throwing', () => {
  for (const file of FILES) {
    const source = readFileSync(file, 'utf8')
    const start = source.indexOf('waitForRegistration:function(cb)')
    const end = source.indexOf('addConnection:', start)
    assert.notEqual(start, -1, `${file.pathname} has the push registry`)
    assert.notEqual(end, -1, `${file.pathname} has the member after the push registry waiter`)
    const body = source.slice(start, end)
    assert.match(body, /this\.pendingPollCallback = cb;/, `${file.pathname} accepts the new waiter`)
    assert.doesNotMatch(body, /There can only be one waiter/, `${file.pathname} does not throw at the new waiter`)
  }
})
