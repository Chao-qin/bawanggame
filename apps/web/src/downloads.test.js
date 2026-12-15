import assert from 'node:assert/strict'
import test from 'node:test'
import { createDownloads, createMemoryStore, parseContentRange } from './downloads.js'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

async function waitFor(check, message = 'condition') {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return
    await tick()
  }
  throw new Error('timed out waiting for ' + message)
}

function bytes(text) {
  return new TextEncoder().encode(text)
}

/** A response whose body is released chunk by chunk, so a test can hold a download mid-flight. */
function gatedFetch(all, { ignoreRange = false, chunk = 4, etag = '"v1"' } = {}) {
  const calls = []
  let release = () => {}
  let started = 0
  async function fetchImpl(url, { headers = {}, signal } = {}) {
    calls.push(headers)
    let start = 0
    if (headers.Range && !ignoreRange) start = Number(/^bytes=(\d+)-/.exec(headers.Range)?.[1] || 0)
    const body = all.slice(start)
    let position = 0
    const stream = new ReadableStream({
      start(controller) {
        started += 1
        let closed = false
        const abort = () => {
          if (closed) return
          closed = true
          try { controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })) } catch (_) {}
        }
        signal?.addEventListener('abort', abort)
        release = () => {
          if (closed) return
          const part = body.slice(position, position + chunk)
          position += part.length
          if (!part.length) {
            closed = true
            controller.close()
            return
          }
          controller.enqueue(part)
          if (position >= body.length) {
            closed = true
            controller.close()
          }
        }
      },
    })
    return new Response(stream, {
      status: start > 0 ? 206 : 200,
      headers: {
        etag,
        'content-length': String(body.length),
        ...(start > 0 ? { 'content-range': `bytes ${start}-${all.length - 1}/${all.length}` } : {}),
      },
    })
  }
  return { fetchImpl, calls, release: () => release(), get started() { return started } }
}

function manager(store, fetchImpl, clientId = 'test-tab') {
  return createDownloads({ store, fetchImpl, now: () => Date.now(), clientId })
}

test('parseContentRange understands a normal and an unknown-size range', () => {
  assert.deepEqual(parseContentRange('bytes 100-199/1000'), { start: 100, end: 199, total: 1000 })
  assert.deepEqual(parseContentRange('bytes 0-0/*'), { start: 0, end: 0, total: null })
  assert.equal(parseContentRange('nonsense'), null)
})

test('a download streams into the store, reports progress and resolves its bytes', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all, { chunk: 4 })
  const queue = manager(store, fetcher.fetchImpl)
  const seen = []
  queue.subscribe((jobs) => seen.push(jobs[0]?.loaded ?? 0))

  const promise = queue.start({ id: 'game:1', url: '/jar/a.jar', label: 'A', kind: 'j2me' })
  await waitFor(() => fetcher.started === 1, 'first request')
  fetcher.release()
  await waitFor(() => queue.list()[0]?.loaded === 4, 'first chunk')
  fetcher.release()
  fetcher.release()
  const { blob, job } = await promise

  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.status, 'ready')
  assert.ok(seen.includes(4))
  assert.equal(queue.list().length, 1)
  assert.equal(await store.size('game:1'), all.length)
  assert.equal(await queue.ack('game:1'), true)
  assert.deepEqual(queue.list(), [])
  assert.equal(await store.size('game:1'), 0)
})

test('pause keeps the stored bytes and resume asks for a Range from there', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all, { chunk: 4 })
  const queue = manager(store, fetcher.fetchImpl)

  const promise = queue.start({ id: 'game:2', url: '/jar/b.jar', label: 'B' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  await waitFor(() => queue.list()[0]?.loaded === 4)
  queue.pause('game:2')
  await waitFor(() => queue.list()[0]?.status === 'paused')
  assert.equal(queue.list()[0].loaded, 4)
  assert.equal(queue.list()[0].live, true)

  const resumed = queue.resume('game:2')
  await waitFor(() => fetcher.calls.length === 2)
  assert.equal(fetcher.calls[1].Range, 'bytes=4-')
  assert.equal(fetcher.calls[1]['If-Range'], '"v1"')
  fetcher.release()
  fetcher.release()
  const { blob } = await resumed

  assert.equal(await blob.text(), 'abcdefghij')
  await promise.catch(() => {})
})

test('a reload marks a downloading job interrupted and resumes it from the saved bytes', async () => {
  const all = bytes('0123456789')
  const store = createMemoryStore()
  const first = gatedFetch(all, { chunk: 4 })
  const before = manager(store, first.fetchImpl)

  before.start({ id: 'game:3', url: '/jar/c.jar', label: 'C' }).catch(() => {})
  await waitFor(() => first.started === 1)
  first.release()
  await waitFor(() => before.list()[0]?.loaded === 4)

  // A refresh: a new queue reads the same store while the old request is simply gone.
  const second = gatedFetch(all, { chunk: 4 })
  const after = manager(store, second.fetchImpl)
  const restored = await after.restore()
  assert.equal(restored.length, 1)
  assert.equal(restored[0].status, 'interrupted')
  assert.equal(restored[0].loaded, 4)
  assert.equal(restored[0].live, false)

  const promise = after.resume('game:3')
  await waitFor(() => second.started === 1)
  assert.equal(second.calls[0].Range, 'bytes=4-')
  second.release()
  second.release()
  const { blob } = await promise
  assert.equal(await blob.text(), '0123456789')
})

test('another tab leaves a live download alone and adopts it only once it is stale', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const first = gatedFetch(all)
  const owner = manager(store, first.fetchImpl, 'tab-a')
  owner.start({ id: 'game:3b', url: '/jar/c.jar' }).catch(() => {})
  await waitFor(() => first.started === 1)
  first.release()
  await waitFor(() => owner.list()[0]?.loaded === 4)

  const other = manager(store, gatedFetch(all).fetchImpl, 'tab-b')
  assert.deepEqual(await other.restore(), [])

  // A heartbeat older than the liveness window means the owner is gone.
  const saved = (await store.list())[0]
  await store.put({ ...saved, updatedAt: Date.now() - 60_000 })
  const late = manager(store, gatedFetch(all).fetchImpl, 'tab-c')
  const adopted = await late.restore()
  assert.equal(adopted.length, 1)
  assert.equal(adopted[0].status, 'interrupted')
  assert.equal(adopted[0].loaded, 4)
  assert.equal(adopted[0].live, false)
})

test('restoring a complete job finishes it without asking the server for bytes past the end', async () => {
  const all = bytes('0123456789')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'game:complete', url: '/jar/complete.jar', label: 'C', total: all.length, loaded: all.length, status: 'downloading', client: 'test-tab', createdAt: now, updatedAt: now })
  await store.append('game:complete', 0, new Blob([all.slice(0, 4)]))
  await store.append('game:complete', 4, new Blob([all.slice(4)]))
  let calls = 0
  const queue = manager(store, async () => { calls += 1; throw new Error('must not fetch') })
  const restored = await queue.restore()
  assert.equal(restored[0].loaded, all.length)
  const { blob, job } = await queue.start({ id: 'game:complete', url: '/jar/complete.jar', label: 'C' })
  assert.equal(await blob.text(), '0123456789')
  assert.equal(job.status, 'ready')
  assert.equal(calls, 0)
  assert.equal(await store.size('game:complete'), all.length)
  await queue.ack('game:complete')
  assert.equal(await store.size('game:complete'), 0)
})

test('another tab cannot start a job that is still live elsewhere', async () => {
  const store = createMemoryStore()
  const first = gatedFetch(bytes('abcdefghij'))
  const owner = manager(store, first.fetchImpl, 'tab-a')
  owner.start({ id: 'game:busy', url: '/jar/busy.jar' }).catch(() => {})
  await waitFor(() => first.started === 1)
  first.release()
  await waitFor(() => owner.list()[0]?.loaded === 4)

  let secondCalls = 0
  const other = manager(store, async () => { secondCalls += 1; throw new Error('must not fetch') }, 'tab-b')
  await assert.rejects(other.start({ id: 'game:busy', url: '/jar/busy.jar' }), (error) => error.code === 'busy_elsewhere')
  assert.equal(secondCalls, 0)
})

test('two copies of a tab serialize the same job instead of corrupting its chunks', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all, { chunk: 4 })
  // Web Locks serializes documents; the fake follows the same request(name, options, callback) contract.
  const chains = new Map()
  const locks = {
    request(name, _options, callback) {
      const previous = chains.get(name) || Promise.resolve()
      const run = previous.then(() => callback())
      chains.set(name, run.catch(() => {}))
      return run
    },
  }
  const one = createDownloads({ store, fetchImpl: fetcher.fetchImpl, now: () => Date.now(), clientId: 'copied', locks })
  const two = createDownloads({ store, fetchImpl: fetcher.fetchImpl, now: () => Date.now(), clientId: 'copied', locks })
  const first = one.start({ id: 'game:dup', url: '/jar/dup.jar', label: 'D' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  await waitFor(() => one.list()[0]?.loaded === 4)
  const second = two.start({ id: 'game:dup', url: '/jar/dup.jar', label: 'D' })
  fetcher.release()
  fetcher.release()
  const [a, b] = await Promise.all([first, second])
  assert.equal(await a.blob.text(), 'abcdefghij')
  assert.equal(await b.blob.text(), 'abcdefghij')
  // The second writer waited for the lock, then reused the complete stored file instead of fetching it again.
  assert.equal(fetcher.started, 1)
  assert.equal(await store.size('game:dup'), all.length)
  assert.equal(await one.ack('game:dup'), true)
  assert.equal(await store.size('game:dup'), 0)
})

test('a held lock rejects a copied tab even when the client id is identical', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all)
  const held = new Set()
  const locks = {
    async request(name, _options, callback) {
      held.add(name)
      try { return await callback() } finally { held.delete(name) }
    },
    async query() { return { held: [...held].map((name) => ({ name })), pending: [] } },
  }
  const one = createDownloads({ store, fetchImpl: fetcher.fetchImpl, now: () => Date.now(), clientId: 'copied', locks })
  one.start({ id: 'game:held', url: '/jar/held.jar' }).catch(() => {})
  await waitFor(() => fetcher.started === 1)
  let secondCalls = 0
  const second = createDownloads({ store, fetchImpl: async () => { secondCalls += 1; throw new Error('must not fetch') }, now: () => Date.now(), clientId: 'copied', locks })
  await assert.rejects(second.start({ id: 'game:held', url: '/jar/held.jar' }), (error) => error.code === 'busy_elsewhere')
  assert.equal(secondCalls, 0)
})

test('an unusable IndexedDB store falls back to memory and says resume is unavailable', async () => {
  const unavailable = () => {
    const error = new Error('storage')
    error.code = 'storage_unavailable'
    throw error
  }
  const broken = {
    persistent: true,
    list: async () => unavailable(),
    get: async () => unavailable(),
    put: async () => unavailable(),
    remove: async () => unavailable(),
    append: async () => unavailable(),
    clear: async () => unavailable(),
    size: async () => unavailable(),
    blob: async () => unavailable(),
  }
  const fetcher = gatedFetch(bytes('abcdefghij'))
  const queue = createDownloads({ store: broken, fetchImpl: fetcher.fetchImpl, now: () => Date.now(), clientId: 'tab' })
  assert.equal(queue.persistent, true)
  const promise = queue.start({ id: 'game:fallback', url: '/jar/fallback.jar', label: 'F' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  fetcher.release()
  fetcher.release()
  const { blob } = await promise
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(queue.persistent, false)
})

test('a start during an in-flight pause re-queues instead of hanging', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all, { chunk: 4 })
  const queue = manager(store, fetcher.fetchImpl)
  const promise = queue.start({ id: 'game:race', url: '/jar/race.jar', label: 'R' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  await waitFor(() => queue.list()[0]?.loaded === 4)
  queue.pause('game:race')
  queue.start({ id: 'game:race', url: '/jar/race.jar', label: 'R' }).catch(() => {})
  await waitFor(() => fetcher.started === 2)
  fetcher.release()
  fetcher.release()
  const { blob } = await promise
  assert.equal(await blob.text(), 'abcdefghij')
})

test('a server that ignores Range answers 200 and the download restarts visibly', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all, { chunk: 4, ignoreRange: true })
  const queue = manager(store, fetcher.fetchImpl)

  const promise = queue.start({ id: 'game:4', url: '/jar/d.jar', label: 'D' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  await waitFor(() => queue.list()[0]?.loaded === 4)
  queue.pause('game:4')
  await waitFor(() => queue.list()[0]?.status === 'paused')

  const resumed = queue.resume('game:4')
  await waitFor(() => fetcher.started === 2)
  assert.equal(fetcher.calls[1].Range, 'bytes=4-')
  assert.equal(queue.list()[0].loaded, 0)
  assert.equal(queue.list()[0].error, '该来源不支持断点续传，已重新开始')
  fetcher.release()
  fetcher.release()
  fetcher.release()
  const { blob, job } = await resumed
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.restarted, true)
  await promise.catch(() => {})
})

test('cancel aborts, rejects and deletes the stored bytes', async () => {
  const store = createMemoryStore()
  const fetcher = gatedFetch(bytes('abcdefghij'))
  const queue = manager(store, fetcher.fetchImpl)

  const promise = queue.start({ id: 'game:5', url: '/jar/e.jar', label: 'E' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  await waitFor(() => queue.list()[0]?.loaded === 4)

  await queue.cancel('game:5')
  await assert.rejects(promise, (error) => error.code === 'cancelled')
  assert.deepEqual(queue.list(), [])
  assert.equal(await store.size('game:5'), 0)
})

test('two starts queue behind the first download instead of running together', async () => {
  const store = createMemoryStore()
  const fetcher = gatedFetch(bytes('abcdefghij'))
  const queue = manager(store, fetcher.fetchImpl)

  const one = queue.start({ id: 'game:6a', url: '/jar/f.jar', label: 'F' })
  const two = queue.start({ id: 'game:6b', url: '/jar/g.jar', label: 'G' })
  await waitFor(() => fetcher.started === 1)
  assert.equal(queue.list().filter((job) => job.status === 'downloading').length, 1)
  assert.equal(queue.list().find((job) => job.id === 'game:6b').status, 'queued')

  fetcher.release()
  fetcher.release()
  fetcher.release()
  await one
  await waitFor(() => fetcher.started === 2)
  fetcher.release()
  fetcher.release()
  fetcher.release()
  await two
})

test('a quota error fails the job with a storage message and keeps it visible', async () => {
  const store = createMemoryStore()
  const original = store.append.bind(store)
  store.append = async () => {
    const error = new Error('quota')
    error.name = 'QuotaExceededError'
    throw error
  }
  const fetcher = gatedFetch(bytes('abcdefghij'))
  const queue = manager(store, fetcher.fetchImpl)

  const promise = queue.start({ id: 'game:7', url: '/jar/h.jar', label: 'H' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  await assert.rejects(promise, (error) => /存储空间不足/.test(error.message))
  const [job] = queue.list()
  assert.equal(job.status, 'failed')
  assert.match(job.error, /存储空间不足/)
  store.append = original
})

test('a finished download and its installer survive a reload until the library acknowledges them', async () => {
  const all = bytes('0123456789')
  const store = createMemoryStore()
  const first = gatedFetch(all, { chunk: 4 })
  const before = manager(store, first.fetchImpl, 'tab-a')
  const installer = { type: 'j2me', id: '42', name: '仙剑', iconUrl: '/icon.png' }
  const promise = before.start({ id: 'store:j2me:42', url: '/__52java/download?id=42', label: '仙剑', installer })
  await waitFor(() => first.started === 1)
  first.release()
  first.release()
  first.release()
  const { blob, job } = await promise
  assert.equal(await blob.text(), '0123456789')
  assert.equal(job.status, 'ready')
  assert.deepEqual(job.installer, installer)

  const after = createDownloads({
    store,
    fetchImpl: async () => { throw new Error('must not fetch a ready download') },
    now: () => Date.now(),
    clientId: 'tab-b',
  })
  const restored = await after.restore()
  assert.equal(restored.length, 1)
  assert.equal(restored[0].status, 'ready')
  assert.deepEqual(restored[0].installer, installer)
  const again = await after.start({ id: 'store:j2me:42', url: '/__52java/download?id=42', label: '仙剑' })
  assert.equal(await again.blob.text(), '0123456789')
  assert.equal(again.job.status, 'ready')
  assert.equal(await after.readBlob('store:j2me:42').then((value) => value?.size), 10)
  assert.equal(await after.ack('store:j2me:42'), true)
  assert.equal(await store.size('store:j2me:42'), 0)
})

test('an interrupted store job keeps its installer and finishes from the same bytes', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const first = gatedFetch(all, { chunk: 4 })
  const installer = { type: 'j2me', id: '7', name: 'G' }
  const before = manager(store, first.fetchImpl)
  before.start({ id: 'store:j2me:7', url: '/__52java/download?id=7', label: 'G', installer }).catch(() => {})
  await waitFor(() => first.started === 1)
  first.release()
  await waitFor(() => before.list()[0]?.loaded === 4)

  const second = gatedFetch(all, { chunk: 4 })
  const after = manager(store, second.fetchImpl)
  const restored = await after.restore()
  assert.equal(restored[0].status, 'interrupted')
  assert.deepEqual(restored[0].installer, installer)
  const promise = after.resume('store:j2me:7')
  await waitFor(() => second.started === 1)
  assert.equal(second.calls[0].Range, 'bytes=4-')
  second.release()
  second.release()
  const { blob, job } = await promise
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.status, 'ready')
  assert.deepEqual(job.installer, installer)
  assert.equal(await after.readBlob('store:j2me:7').then((value) => value?.size), all.length)
  await after.ack('store:j2me:7')
})

test('ack ignores a task that is still downloading', async () => {
  const store = createMemoryStore()
  const fetcher = gatedFetch(bytes('abcdefghij'))
  const queue = manager(store, fetcher.fetchImpl)
  queue.start({ id: 'game:live', url: '/jar/live.jar' }).catch(() => {})
  await waitFor(() => fetcher.started === 1)
  assert.equal(await queue.ack('game:live'), false)
  assert.equal(queue.list()[0].status, 'downloading')
  await queue.cancel('game:live')
})

test('restore reads the saved queue once per document', async () => {
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'game:first', url: '/jar/first.jar', label: 'First', status: 'interrupted', loaded: 4, total: 4, client: 'test-tab', createdAt: now, updatedAt: now })
  await store.append('game:first', 0, new Blob([bytes('abcd')]))
  const queue = manager(store, async () => { throw new Error('must not fetch') })
  const first = await queue.restore()
  assert.deepEqual(first.map((job) => job.id), ['game:first'])

  // A later stored record is not picked up by this document: the queue is a one-shot snapshot.
  await store.put({ id: 'game:later', url: '/jar/later.jar', label: 'Later', status: 'interrupted', loaded: 4, total: 4, client: 'test-tab', createdAt: now + 1, updatedAt: now + 1 })
  await store.append('game:later', 0, new Blob([bytes('efgh')]))
  const second = await queue.restore()
  assert.deepEqual(second.map((job) => job.id), ['game:first'])
  assert.ok((await store.list()).some((job) => job.id === 'game:later'))
})

test('a ready download is not purged by the interrupted-task TTL', async () => {
  const store = createMemoryStore()
  const now = Date.now()
  const old = now - 8 * 24 * 60 * 60 * 1000
  await store.put({ id: 'store:j2me:old', url: '/__52java/download?id=old', label: 'Old', total: 4, loaded: 4, status: 'ready', installer: { type: 'j2me', id: 'old', name: 'Old' }, createdAt: old, updatedAt: old })
  await store.append('store:j2me:old', 0, new Blob([bytes('abcd')]))
  const queue = createDownloads({ store, fetchImpl: async () => { throw new Error('must not fetch') }, now: () => now, clientId: 'test-tab' })
  const restored = await queue.restore()
  assert.equal(restored.length, 1)
  assert.equal(restored[0].status, 'ready')
  assert.equal(restored[0].loaded, 4)
  assert.equal(await queue.ack('store:j2me:old'), true)
  assert.equal(await store.size('store:j2me:old'), 0)
})

test('a ready job with missing chunks resumes from the bytes that are really stored', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'store:j2me:short', url: '/__52java/download?id=short', label: 'Short', total: 10, loaded: 10, status: 'ready', installer: { type: 'j2me', id: 'short', name: 'Short' }, createdAt: now, updatedAt: now })
  await store.append('store:j2me:short', 0, new Blob([all.slice(0, 4)]))
  const fetcher = gatedFetch(all, { chunk: 4 })
  const queue = manager(store, fetcher.fetchImpl)
  const promise = queue.start({ id: 'store:j2me:short', url: '/__52java/download?id=short', label: 'Short' })
  await waitFor(() => fetcher.started === 1, 'the re-download')
  // The stored size, not the stale ready metadata, decides where the transfer continues.
  assert.equal(fetcher.calls[0].Range, 'bytes=4-')
  fetcher.release()
  fetcher.release()
  fetcher.release()
  const { blob, job } = await promise
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.status, 'ready')
  assert.equal(await store.size('store:j2me:short'), all.length)
  await queue.ack('store:j2me:short')
})

test('a short ready record becomes a visible interrupted task with a fresh TTL', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'store:j2me:short-old', url: '/__52java/download?id=short-old', label: 'Short old', total: all.length, loaded: all.length, status: 'ready', createdAt: now - 8 * 24 * 60 * 60 * 1000, updatedAt: now - 8 * 24 * 60 * 60 * 1000 })
  await store.append('store:j2me:short-old', 0, new Blob([all.slice(0, 4)]))
  const queue = createDownloads({ store, fetchImpl: async () => { throw new Error('must not fetch') }, now: () => now, clientId: 'test-tab' })
  const restored = await queue.restore()
  assert.equal(restored[0].status, 'interrupted')
  assert.equal(restored[0].loaded, 4)
  assert.ok(restored[0].updatedAt >= now)

  // Six days later the refreshed timestamp still keeps the interrupted bytes; the old finish time would be 14 days old.
  const later = createDownloads({ store, fetchImpl: async () => { throw new Error('must not fetch') }, now: () => now + 6 * 24 * 60 * 60 * 1000, clientId: 'test-tab' })
  const kept = await later.restore()
  assert.equal(kept.length, 1)
  assert.equal(kept[0].status, 'interrupted')
  await later.cancel('store:j2me:short-old')
})

test('start() on an in-memory ready job whose chunks were evicted downloads it again', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const fetcher = gatedFetch(all, { chunk: 4 })
  const queue = manager(store, fetcher.fetchImpl)
  const first = queue.start({ id: 'store:j2me:evicted', url: '/jar/evicted.jar', label: 'Evicted' })
  await waitFor(() => fetcher.started === 1)
  fetcher.release()
  fetcher.release()
  fetcher.release()
  const done = await first
  assert.equal(done.job.status, 'ready')
  assert.equal(await store.size('store:j2me:evicted'), all.length)

  await store.clear('store:j2me:evicted')
  const second = queue.start({ id: 'store:j2me:evicted', url: '/jar/evicted.jar', label: 'Evicted' })
  await waitFor(() => fetcher.started === 2, 'the re-download')
  assert.equal(fetcher.calls[1].Range, undefined)
  fetcher.release()
  fetcher.release()
  fetcher.release()
  const again = await second
  assert.equal(await again.blob.text(), 'abcdefghij')
  assert.equal(again.job.status, 'ready')
  await queue.ack('store:j2me:evicted')
})

function corsResponse(body, headers = {}) {
  const response = new Response(body, { status: 200, headers })
  Object.defineProperty(response, 'type', { value: 'cors' })
  return response
}

test('a cross-origin compressed Content-Length does not reject the decoded body', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  // GitHub Pages gzips the MRP mirror: the browser decodes 10 bytes while CORS exposes a compressed length of 6.
  const queue = manager(store, async () => corsResponse(all, { 'content-length': '6' }))
  const { blob, job } = await queue.start({ id: 'runtime:mrp:cors', url: 'https://vmrp.github.io/public/mrps/a.mrp', total: all.length })
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.total, all.length)
  await queue.ack('runtime:mrp:cors')
})

test('a caller-provided total repairs a failed job saved with a compressed length', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:old', url: 'https://vmrp.github.io/public/mrps/old.mrp', total: 6, loaded: all.length, status: 'failed', client: 'test-tab', createdAt: now, updatedAt: now })
  await store.append('runtime:mrp:old', 0, new Blob([all]))
  const queue = manager(store, async () => { throw new Error('must not fetch') })
  const { blob, job } = await queue.start({ id: 'runtime:mrp:old', url: 'https://vmrp.github.io/public/mrps/old.mrp', total: all.length })
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.total, all.length)
  assert.equal(job.status, 'ready')
  await queue.ack('runtime:mrp:old')
})

test('a same-origin short body is still reported as incomplete with a player-facing message', async () => {
  const store = createMemoryStore()
  const queue = manager(store, async () => new Response(bytes('123456'), { headers: { 'content-length': '10' } }))
  await assert.rejects(
    queue.start({ id: 'jar:short', url: '/jar/short.jar' }),
    (error) => error.code === 'incomplete' && error.message === '下载没有完成，请检查网络后重试',
  )
})

test('a cross-origin mirror whose preflight rejects Range falls back to a full GET', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:cors-resume', url: 'https://mirror.test/a.mrp', total: all.length, loaded: 4, status: 'interrupted', client: 'other-tab', createdAt: now, updatedAt: now - 60_000 })
  await store.append('runtime:mrp:cors-resume', 0, new Blob([all.slice(0, 4)]))
  const calls = []
  const fetcher = async (url, { headers = {} } = {}) => {
    calls.push(headers)
    if (headers.Range) throw new TypeError('Failed to fetch')
    return new Response(all, { headers: { 'content-length': String(all.length) } })
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: { origin: 'http://app.test', href: 'http://app.test/' }, configurable: true })
  try {
    const queue = manager(store, fetcher)
    const { blob } = await queue.start({ id: 'runtime:mrp:cors-resume', url: 'https://mirror.test/a.mrp', total: all.length })
    assert.equal(await blob.text(), 'abcdefghij')
    assert.equal(calls.length, 2)
    assert.equal(calls[0].Range, 'bytes=4-')
    assert.equal(calls[1].Range, undefined)
    await queue.ack('runtime:mrp:cors-resume')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'location', descriptor)
    else delete globalThis.location
  }
})

test('a CORS mirror that exposes Content-Range still resumes instead of restarting', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:cors-range', url: 'https://mirror.test/range.mrp', total: all.length, loaded: 4, status: 'interrupted', client: 'other-tab', createdAt: now, updatedAt: now - 60_000 })
  await store.append('runtime:mrp:cors-range', 0, new Blob([all.slice(0, 4)]))
  const calls = []
  const fetcher = async (url, { headers = {} } = {}) => {
    calls.push(headers)
    const response = new Response(all.slice(4), { status: 206, headers: { 'content-range': 'bytes 4-9/10', 'content-length': '6' } })
    Object.defineProperty(response, 'type', { value: 'cors' })
    return response
  }
  const queue = manager(store, fetcher)
  const { blob } = await queue.start({ id: 'runtime:mrp:cors-range', url: 'https://mirror.test/range.mrp', total: all.length })
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].Range, 'bytes=4-')
  await queue.ack('runtime:mrp:cors-range')
})

test('a CORS mirror that hides Content-Range falls back to a full GET', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:cors-hidden', url: 'https://mirror.test/hidden.mrp', total: all.length, loaded: 4, status: 'interrupted', client: 'other-tab', createdAt: now, updatedAt: now - 60_000 })
  await store.append('runtime:mrp:cors-hidden', 0, new Blob([all.slice(0, 4)]))
  const calls = []
  const fetcher = async (url, { headers = {} } = {}) => {
    calls.push(headers)
    if (headers.Range) {
      const response = new Response(all.slice(4), { status: 206, headers: { 'content-length': '6' } })
      Object.defineProperty(response, 'type', { value: 'cors' })
      return response
    }
    return new Response(all, { headers: { 'content-length': String(all.length) } })
  }
  const queue = manager(store, fetcher)
  const { blob } = await queue.start({ id: 'runtime:mrp:cors-hidden', url: 'https://mirror.test/hidden.mrp', total: all.length })
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].Range, 'bytes=4-')
  assert.equal(calls[1].Range, undefined)
  await queue.ack('runtime:mrp:cors-hidden')
})

test('restoring a legacy compressed-length failure repairs its total and message', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:legacy', kind: 'mrp', url: 'https://mirror.test/legacy.mrp', total: 6, loaded: 0, status: 'failed', error: '下载内容不完整（10/6）', client: 'test-tab', createdAt: now, updatedAt: now })
  await store.append('runtime:mrp:legacy', 0, new Blob([all]))
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: { origin: 'http://app.test', href: 'http://app.test/' }, configurable: true })
  try {
    const queue = manager(store, async () => { throw new Error('must not fetch') })
    const restored = await queue.restore()
    assert.equal(restored[0].total, all.length)
    assert.equal(restored[0].error, '下载没有完成，请检查网络后重试')
    await queue.cancel('runtime:mrp:legacy')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'location', descriptor)
    else delete globalThis.location
  }
})

test('a same-origin 200 response replaces a stale total with the new length', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const queue = manager(store, async () => new Response(all, { headers: { 'content-length': String(all.length) } }))
  const { blob, job } = await queue.start({ id: 'jar:grown', url: '/jar/grown.jar', total: 6 })
  assert.equal(await blob.text(), 'abcdefghij')
  assert.equal(job.total, all.length)
  await queue.ack('jar:grown')
})

test('resuming after a restore repair finishes from the stored bytes without fetching', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:repair', kind: 'mrp', url: 'https://mirror.test/repair.mrp', total: 6, loaded: 0, status: 'failed', error: '下载内容不完整（10/6）', client: 'test-tab', createdAt: now, updatedAt: now })
  await store.append('runtime:mrp:repair', 0, new Blob([all]))
  let calls = 0
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: { origin: 'http://app.test', href: 'http://app.test/' }, configurable: true })
  try {
    const queue = manager(store, async () => { calls += 1; throw new Error('must not fetch') })
    await queue.restore()
    const { blob, job } = await queue.resume('runtime:mrp:repair')
    assert.equal(await blob.text(), 'abcdefghij')
    assert.equal(job.status, 'ready')
    assert.equal(calls, 0)
    await queue.ack('runtime:mrp:repair')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'location', descriptor)
    else delete globalThis.location
  }
})

test('a failed plain-GET fallback keeps the stored partial bytes', async () => {
  const all = bytes('abcdefghij')
  const store = createMemoryStore()
  const now = Date.now()
  await store.put({ id: 'runtime:mrp:offline', url: 'https://mirror.test/offline.mrp', total: all.length, loaded: 4, status: 'interrupted', client: 'other-tab', createdAt: now, updatedAt: now - 60_000 })
  await store.append('runtime:mrp:offline', 0, new Blob([all.slice(0, 4)]))
  const queue = manager(store, async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(queue.start({ id: 'runtime:mrp:offline', url: 'https://mirror.test/offline.mrp', total: all.length }))
  assert.equal(await store.size('runtime:mrp:offline'), 4)
  await queue.cancel('runtime:mrp:offline')
})
