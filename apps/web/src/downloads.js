// One download queue for every file the page fetches on the player's behalf: the store's games, the J2ME runtime's
// classes and game jars, MRP files and web (SWF) games. A download is written to IndexedDB as it arrives, so a refresh
// keeps the bytes it already has and can ask the server for the rest with a Range request. The UI (DownloadTray) reads
// the same queue; nothing here touches React.
//
// The queue is deliberately serial: two large jars on a phone connection would only make both slower. Pausing aborts
// the network request but keeps the stored chunks; resuming asks for `Range: bytes=<loaded>-`. A server that ignores
// Range answers 200, in which case the chunks are dropped and the file starts again — visibly, never silently.

const DB_NAME = 'xiaochao-downloads'
const DB_VERSION = 1
const JOBS = 'jobs'
const CHUNKS = 'chunks'
const DAY = 24 * 60 * 60 * 1000
export const INTERRUPTED_TTL = 7 * DAY

export const DOWNLOAD_STATUS = Object.freeze({
  queued: 'queued',
  downloading: 'downloading',
  paused: 'paused',
  interrupted: 'interrupted',
  failed: 'failed',
  // The bytes are on disk, but the caller that asked for them (the store's local library, a runtime) has not
  // confirmed their use yet. Keeping the chunks until `ack` closes the window where a reload or a slow JAR/DB
  // write lost a finished download with no trace.
  ready: 'ready',
  done: 'done',
})

function downloadError(code, message, cause) {
  const error = new Error(message, { cause })
  error.code = code
  return error
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionDone(tx, value) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(value)
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('download storage failed'))
  })
}

let databasePromise

function database() {
  if (typeof indexedDB === 'undefined') return Promise.reject(downloadError('storage_unavailable', '本机存储不可用'))
  if (databasePromise) return databasePromise
  let openPromise
  const promise = new Promise((resolve, reject) => {
    let request
    const fail = (error) => {
      if (databasePromise === openPromise) databasePromise = undefined
      reject(error)
    }
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (cause) {
      fail(downloadError('storage_unavailable', '无法打开下载存储', cause))
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(CHUNKS)) {
        const chunks = db.createObjectStore(CHUNKS, { keyPath: ['jobId', 'offset'] })
        chunks.createIndex('jobId', 'jobId')
      }
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        if (databasePromise === openPromise) databasePromise = undefined
      }
      resolve(db)
    }
    request.onerror = () => fail(downloadError('storage_unavailable', '无法打开下载存储', request.error))
    request.onblocked = () => fail(downloadError('storage_blocked', '下载存储正被其他页面占用'))
  })
  openPromise = promise
  databasePromise = promise
  promise.catch(() => {
    if (databasePromise === promise) databasePromise = undefined
  })
  return databasePromise
}

/** The real store. `size`/`blob` read the chunks back, which is what a refresh restarts from. */
export function createIndexedDbStore() {
  const run = (mode, operate) => database().then((db) => {
    const tx = db.transaction([JOBS, CHUNKS], mode)
    let value
    try {
      value = operate(tx)
    } catch (cause) {
      try { tx.abort() } catch (_) {}
      return Promise.reject(cause)
    }
    return transactionDone(tx, value)
  })

  return {
    persistent: true,
    async list() {
      const db = await database()
      const tx = db.transaction(JOBS, 'readonly')
      return requestValue(tx.objectStore(JOBS).getAll())
    },
    async put(job) {
      await run('readwrite', (tx) => tx.objectStore(JOBS).put({ ...job }))
    },
    async get(id) {
      const db = await database()
      const tx = db.transaction(JOBS, 'readonly')
      return requestValue(tx.objectStore(JOBS).get(id))
    },
    async remove(id) {
      await run('readwrite', (tx) => {
        tx.objectStore(JOBS).delete(id)
        const index = tx.objectStore(CHUNKS).index('jobId')
        const cursor = index.openKeyCursor(IDBKeyRange.only(id))
        cursor.onsuccess = () => {
          const next = cursor.result
          if (!next) return
          tx.objectStore(CHUNKS).delete(next.primaryKey)
          next.continue()
        }
      })
    },
    async append(jobId, offset, data) {
      await run('readwrite', (tx) => tx.objectStore(CHUNKS).put({ jobId, offset, data }))
    },
    async clear(jobId) {
      await run('readwrite', (tx) => {
        const index = tx.objectStore(CHUNKS).index('jobId')
        const cursor = index.openKeyCursor(IDBKeyRange.only(jobId))
        cursor.onsuccess = () => {
          const next = cursor.result
          if (!next) return
          tx.objectStore(CHUNKS).delete(next.primaryKey)
          next.continue()
        }
      })
    },
    async size(jobId) {
      const db = await database()
      const tx = db.transaction(CHUNKS, 'readonly')
      const index = tx.objectStore(CHUNKS).index('jobId')
      const parts = await requestValue(index.getAll(IDBKeyRange.only(jobId)))
      return parts.reduce((total, part) => total + (part.data?.size || part.data?.byteLength || 0), 0)
    },
    async blob(jobId) {
      const db = await database()
      const tx = db.transaction(CHUNKS, 'readonly')
      const index = tx.objectStore(CHUNKS).index('jobId')
      const parts = await requestValue(index.getAll(IDBKeyRange.only(jobId)))
      parts.sort((a, b) => a.offset - b.offset)
      return new Blob(parts.map((part) => part.data))
    },
  }
}

/** A store that never persists: used when IndexedDB is unavailable (progress still works, resume cannot). */
export function createMemoryStore() {
  const jobs = new Map()
  const chunks = new Map()
  return {
    persistent: false,
    async list() { return [...jobs.values()].map((job) => ({ ...job })) },
    async put(job) { jobs.set(job.id, { ...job }) },
    async get(id) { return jobs.has(id) ? { ...jobs.get(id) } : undefined },
    async remove(id) { jobs.delete(id); chunks.delete(id) },
    async append(jobId, offset, data) {
      const list = chunks.get(jobId) || []
      list.push({ offset, data })
      chunks.set(jobId, list)
    },
    async clear(jobId) { chunks.delete(jobId) },
    async size(jobId) {
      return (chunks.get(jobId) || []).reduce((total, part) => total + (part.data?.size || part.data?.byteLength || 0), 0)
    },
    async blob(jobId) {
      const parts = [...(chunks.get(jobId) || [])].sort((a, b) => a.offset - b.offset)
      return new Blob(parts.map((part) => part.data))
    },
  }
}

export function parseContentRange(value) {
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(value || '').trim())
  if (!match) return null
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === '*' ? null : Number(match[3]),
  }
}

/** A cross-origin mirror may not allow the Range header through its CORS preflight (GitHub Pages answers 405). */
function crossOrigin(url) {
  try {
    const origin = globalThis.location?.origin
    return Boolean(origin && new URL(url, origin).origin !== origin)
  } catch {
    return false
  }
}

const copy = (job) => ({ ...job })

/** Survives a reload (so the next document recognizes its own interrupted job) but not another tab. */
function sessionClient() {
  try {
    const key = 'xiaochao-download-client'
    const saved = sessionStorage.getItem(key)
    if (saved) return saved
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36)
    sessionStorage.setItem(key, id)
    return id
  } catch (_) {
    return 'client-' + Math.random().toString(36).slice(2)
  }
}

/**
 * The queue. Everything is injected so the state machine is testable without a browser:
 * `store` implements the methods of createMemoryStore; `fetchImpl` is window.fetch.
 */
export function createDownloads({ store: initialStore = null, fetchImpl = (...args) => fetch(...args), now = () => Date.now(), ttl = INTERRUPTED_TTL, maxConcurrent = 1, onChange, scope, clientId = sessionClient(), locks = globalThis.navigator?.locks } = {}) {
  const jobs = new Map()
  const pending = new Map()
  const listeners = new Set()
  const queue = []
  let active = 0
  let restored = null
  let lastEmit = 0
  // IndexedDB can be present but unusable (privacy settings, a blocked open, a corrupted database). Downloads still
  // work from memory in that case; only the resume-across-refresh promise is lost, and the tray says so.
  let storage = initialStore || createMemoryStore()
  const storageFailure = (error) => Boolean(storage?.persistent)
    && (error?.code === 'storage_unavailable' || error?.code === 'storage_blocked')
  const degrade = (error) => {
    if (!storageFailure(error)) return false
    storage = createMemoryStore()
    emit()
    return true
  }
  async function putJob(job) {
    try {
      await storage.put(job)
    } catch (error) {
      if (!degrade(error)) throw error
      await storage.put(job)
    }
  }

  const emit = () => {
    const snapshot = list()
    for (const listener of listeners) {
      try { listener(snapshot) } catch (_) {}
    }
    try { onChange?.(snapshot) } catch (_) {}
  }
  const emitProgress = (force = false) => {
    const stamp = now()
    if (!force && stamp - lastEmit < 120) return
    lastEmit = stamp
    emit()
  }

  async function ensureReady() {
    if (!restored) restored = restore()
    await restored
  }

  // Runs once per document (ensureReady caches it): the in-memory queue is authoritative and is never replaced by an
  // older stored snapshot.
  async function restore() {
    if (!storage) return
    let saved = []
    try { saved = await storage.list() } catch (error) {
      if (degrade(error)) saved = []
    }
    for (const savedJob of saved) {
      if (!savedJob || typeof savedJob.id !== 'string') continue
      const job = copy(savedJob)
      if (job.status === DOWNLOAD_STATUS.done) job.status = DOWNLOAD_STATUS.ready
      const expired = job.updatedAt && now() - job.updatedAt > ttl
      if (scope && !job.id.startsWith(scope)) {
        // A page keeps its hands off another scope's jobs. An expired unfinished task may be cleaned by any page;
        // a finished (`ready`) one stays until its caller acknowledges it or the player deletes it, because silently
        // purging it would recreate the "downloaded game disappeared" bug with a 7-day fuse.
        if (expired && job.status !== DOWNLOAD_STATUS.ready) await storage.remove(job.id).catch(() => {})
        continue
      }
      // An unfinished task expires; a finished one waits for its install however long the player takes.
      if (expired && job.status !== DOWNLOAD_STATUS.ready) {
        await storage.remove(job.id).catch(() => {})
        continue
      }
      job.live = false
      try { job.loaded = await storage.size(job.id) } catch (error) {
        if (degrade(error)) job.loaded = 0
        else job.loaded = Number(job.loaded) || 0
      }
      // A job saved by the earlier compressed-length bug keeps its old error text and a total smaller than the bytes
      // that are actually stored. Repair the display; the next start also passes the catalog's real total.
      if (job.error?.startsWith('下载内容不完整')) job.error = '下载没有完成，请检查网络后重试'
      if (job.total && job.loaded > job.total && crossOrigin(job.url)) job.total = job.loaded
      if (job.status === DOWNLOAD_STATUS.downloading || job.status === DOWNLOAD_STATUS.queued) {
        // Another tab (or the runtime iframe) may still be writing this job; leave it alone. A job from this
        // session's previous document is ours, and an old job with no heartbeat is dead.
        const mine = job.client === clientId
        const stale = !job.updatedAt || now() - job.updatedAt > 20_000
        const held = await jobLockHeld(job.id)
        // A held lock is a live writer, whatever client id a duplicated tab copied. No lock + our own client means a
        // previous document of this session (a reload); no lock + another client is only adopted when stale.
        if (held === true) continue
        if (held === null && !mine && !stale) continue
        job.status = DOWNLOAD_STATUS.interrupted
        await putJob(job).catch(() => {})
      }
      if (job.status === DOWNLOAD_STATUS.ready) {
        // A finished download keeps its bytes until its caller acknowledges them. A record whose chunks are gone
        // cannot be recovered, so it is dropped instead of offering an install that would fail.
        if (!job.loaded) {
          await storage.remove(job.id).catch(() => {})
          continue
        }
        if (job.total && job.loaded < job.total) {
          // A short finished record becomes a visible interrupted task; refresh its timestamp so the ordinary
          // unfinished-task TTL starts from this visit, not from the old finish.
          job.status = DOWNLOAD_STATUS.interrupted
          job.updatedAt = now()
        } else {
          job.total = job.total || job.loaded
        }
        await putJob(job).catch(() => {})
      }
      if (!job.loaded && job.status !== DOWNLOAD_STATUS.interrupted) {
        await storage.remove(job.id).catch(() => {})
        continue
      }
      jobs.set(job.id, job)
    }
    emit()
  }

  function list() {
    return [...jobs.values()].map(copy).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
  }

  function setJob(job, patch, persist = true) {
    Object.assign(job, patch, { updatedAt: now() })
    if (jobs.has(job.id)) jobs.set(job.id, job)
    if (persist && storage) putJob(job).catch(() => {})
    emit()
  }

  function pendingFor(id) {
    let entry = pending.get(id)
    if (entry) return entry
    let resolve
    let reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    promise.catch(() => {})
    entry = { promise, resolve, reject, controller: null, running: false, paused: false, revive: false, canceled: false }
    pending.set(id, entry)
    return entry
  }

  function enqueue(id) {
    if (!queue.includes(id)) queue.push(id)
    pump()
  }

  function pump() {
    while (active < maxConcurrent && queue.length) {
      const id = queue.shift()
      const job = jobs.get(id)
      const entry = pending.get(id)
      if (!job || !entry || entry.running) continue
      active += 1
      run(job, entry).catch(() => {}).finally(() => {
        active -= 1
        pump()
      })
    }
  }

  async function discardChunks(job) {
    job.loaded = 0
    job.etag = null
    if (storage) await storage.clear(job.id).catch(() => {})
  }

  async function finish(job, blob, restarted, entry, heartbeat) {
    clearInterval(heartbeat)
    const finished = {
      ...job,
      status: DOWNLOAD_STATUS.ready,
      loaded: blob.size,
      total: blob.size,
      live: false,
      error: null,
      restarted: restarted || undefined,
      updatedAt: now(),
    }
    // Keep the bytes until the caller says the library/runtime has them. Without this a reload between the last
    // network chunk and the JAR write left no task and no game (the "downloaded game disappeared" report).
    jobs.set(job.id, finished)
    pending.delete(job.id)
    await putJob(finished).catch(() => {})
    entry.running = false
    entry.resolve({ blob, job: copy(finished) })
    emitProgress(true)
  }

  // One writer per job across documents. Browsers expose Web Locks; without them the heartbeat/client guard is the
  // only protection and a duplicated tab can still race (documented residual risk).
  async function acquireJobLock(id, signal) {
    if (!locks?.request) return () => {}
    let release
    // Web Locks resolves request() only after the callback returns. Acquire through a second promise, so holding
    // the lock does not block the download that acquired it.
    await new Promise((resolve, reject) => {
      locks.request(`xiaochao-download:${id}`, { signal }, () => new Promise((done) => {
        release = done
        resolve()
      })).catch(reject)
    })
    return () => { try { release?.() } catch (_) {} }
  }

  // Who is actually writing this job right now? A held Web Lock answers that across documents, even when a copied
  // tab shares the same sessionStorage client id. null means the browser cannot tell us.
  async function jobLockHeld(id) {
    if (!locks?.query) return null
    try {
      const state = await locks.query()
      return (state?.held || []).some((lock) => lock.name === `xiaochao-download:${id}`)
    } catch (_) {
      return null
    }
  }

  async function run(initial, entry) {
    const job = jobs.get(initial.id)
    if (!job) return
    entry.running = true
    const controller = new AbortController()
    entry.controller = controller
    let heartbeat = 0
    let releaseLock = () => {}
    let restarted = false
    try {
      releaseLock = await acquireJobLock(job.id, controller.signal)
      setJob(job, { status: DOWNLOAD_STATUS.downloading, error: null })
      // Another tab must be able to tell this job is alive, so it does not treat it as a dead download.
      heartbeat = setInterval(() => {
        if (storage) storage.put({ ...job, updatedAt: now() }).catch(() => {})
      }, 5000)
      heartbeat?.unref?.()
      if (job.loaded > 0 && storage) {
        // A previous page may have written chunks the job metadata has not seen yet.
        const stored = await storage.size(job.id).catch(() => job.loaded)
        if (stored !== job.loaded) job.loaded = stored
      }
      // The last block may have landed just before a refresh/pause: the file is already complete, and asking for
      // Range: bytes=<total>- would make the server answer 416 and throw the bytes away.
      if (job.total && job.loaded >= job.total && storage) {
        const complete = await storage.blob(job.id).catch(() => null)
        if (complete && complete.size === job.total) {
          await finish(job, complete, false, entry, heartbeat)
          return
        }
        await discardChunks(job)
      }
      let useRange = job.loaded > 0
      let retriedWithoutRange = false
      let response
      let responseRange = null
      for (;;) {
        const headers = {}
        if (useRange) {
          headers.Range = `bytes=${job.loaded}-`
          if (job.etag) headers['If-Range'] = job.etag
        }
        try {
          response = await fetchImpl(job.url, { headers, signal: controller.signal, credentials: 'omit' })
        } catch (error) {
          // A CORS preflight may reject Range even though a plain GET is allowed (GitHub Pages does). Retry the
          // already-downloaded job once from zero instead of failing every attempt.
          if (!useRange || retriedWithoutRange || !(error instanceof TypeError)) throw error
          // Keep the stored chunks until the plain GET actually answers: an offline failure must not throw away a
          // resumable partial file. The 200 branch below discards them once the server sends a full body.
          restarted = true
          retriedWithoutRange = true
          useRange = false
          Object.assign(job, { restarted: true, error: '该来源不支持断点续传，已重新开始' })
          continue
        }
        if (useRange && response.status === 206) {
          responseRange = parseContentRange(response.headers.get('content-range'))
          if (!responseRange || responseRange.start !== job.loaded) {
            // A CORS server may support Range but hide Content-Range. Retrying without Range is the only safe way to
            // continue; a same-origin mismatch is a real server problem and still fails below.
            if (retriedWithoutRange) {
              await discardChunks(job)
              throw downloadError('range_mismatch', '服务器返回的下载区间不一致，请重试')
            }
            restarted = true
            retriedWithoutRange = true
            useRange = false
            Object.assign(job, { restarted: true, error: '该来源不支持断点续传，已重新开始' })
            continue
          }
          if (responseRange.total) job.total = responseRange.total
        }
        break
      }
      if (response.status === 416 && job.loaded > 0) {
        const notSatisfied = /^bytes\s+\*\/(\d+)$/i.exec(response.headers.get('content-range') || '')
        if (notSatisfied) job.total = Number(notSatisfied[1])
        if (storage) {
          const stored = await storage.size(job.id).catch(() => 0)
          const blob = stored === job.total || (job.total && stored >= job.total) ? await storage.blob(job.id).catch(() => null) : null
          if (blob && (!job.total || blob.size === job.total)) {
            await finish(job, blob, false, entry, heartbeat)
            return
          }
        }
        await discardChunks(job)
        Object.assign(job, { restarted: true, error: '来源文件已变化，重新下载' })
        setJob(job, { status: DOWNLOAD_STATUS.queued })
        clearInterval(heartbeat)
        entry.running = false
        queue.unshift(job.id)
        return
      }
      if (response.status === 200 && job.loaded > 0) {
        await discardChunks(job)
        restarted = true
        Object.assign(job, { restarted: true, error: '该来源不支持断点续传，已重新开始' })
      }
      if (!response.ok) {
        const error = downloadError('http_error', `下载失败（HTTP ${response.status}）`)
        error.status = response.status
        try {
          const body = await response.json()
          if (body && typeof body.error === 'string') error.upstream = body.error
        } catch (_) {}
        throw error
      }
      if (response.status === 206) {
        const range = responseRange
        if (!range || range.start !== job.loaded) {
          await discardChunks(job)
          throw downloadError('range_mismatch', '服务器返回的下载区间不一致，请重试')
        }
        if (range.total) job.total = range.total
      } else {
        // Content-Length is only the file's size when the body is not encoded and the response is same-origin. A
        // cross-origin CORS response hides Content-Encoding (GitHub Pages gzips the MRP mirror), so its Content-Length
        // is the compressed size while fetch delivers the decoded bytes. A caller-provided total or the final blob
        // size is the only trustworthy check there.
        const encoded = response.headers.get('content-encoding')
        const trustedLength = response.type !== 'cors' && !encoded
        const length = trustedLength ? Number(response.headers.get('content-length') || 0) : 0
        if (length) job.total = length
      }
      const etag = response.headers.get('etag')
      if (etag) job.etag = etag
      job.restarted = restarted || undefined
      setJob(job, { total: job.total })

      const trustedLength = response.type !== 'cors' && !response.headers.get('content-encoding')
      const expectedBytes = trustedLength ? Number(response.headers.get('content-length') || 0) : 0
      let receivedBytes = 0
      let offset = job.loaded
      if (!response.body) {
        const buffer = await response.arrayBuffer()
        if (buffer.byteLength) {
          if (storage) await storage.append(job.id, offset, new Blob([buffer]))
          job.loaded = offset + buffer.byteLength
          receivedBytes = buffer.byteLength
          emitProgress(true)
        }
      } else {
        const reader = response.body.getReader()
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value || !value.byteLength) continue
          if (storage) await storage.append(job.id, offset, new Blob([value]))
          offset += value.byteLength
          receivedBytes += value.byteLength
          job.loaded = offset
          emitProgress()
        }
        reader.releaseLock?.()
      }

      if (expectedBytes && receivedBytes !== expectedBytes) {
        throw downloadError('incomplete', '下载没有完成，请检查网络后重试', new Error(`下载内容不完整（${receivedBytes}/${expectedBytes}）`))
      }
      const blob = storage ? await storage.blob(job.id) : new Blob([])
      if (job.total && blob.size !== job.total) {
        throw downloadError('incomplete', '下载没有完成，请检查网络后重试', new Error(`下载内容不完整（${blob.size}/${job.total}）`))
      }
      await finish(job, blob, restarted, entry, heartbeat)
    } catch (cause) {
      clearInterval(heartbeat)
      entry.running = false
      const aborted = cause?.name === 'AbortError' || controller.signal.aborted
      if (entry.canceled) return
      if (aborted && entry.paused) {
        setJob(job, { status: DOWNLOAD_STATUS.paused })
        return
      }
      if (aborted) {
        if (entry.revive) {
          entry.revive = false
          job.live = true
          setJob(job, { status: DOWNLOAD_STATUS.queued })
          if (!queue.includes(job.id)) queue.push(job.id)
          return
        }
        job.live = false
        setJob(job, { status: DOWNLOAD_STATUS.interrupted })
        return
      }
      const quota = cause?.code === 'quota_exceeded' || cause?.name === 'QuotaExceededError'
      const network = cause instanceof TypeError
      const message = quota ? '本机存储空间不足，下载已停止'
        : network ? '网络连接中断，请重试'
          : cause?.message || '下载失败，请检查网络'
      job.live = false
      setJob(job, { status: DOWNLOAD_STATUS.failed, error: message })
      entry.reject(downloadError(cause?.code || 'download_failed', message, cause))
      pending.delete(job.id)
    } finally {
      if (heartbeat) clearInterval(heartbeat)
      releaseLock()
    }
  }

  const api = {
    get persistent() { return Boolean(storage?.persistent) },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    list,
    async start({ id, url, label = '', kind = '', total = null, installer = null }) {
      await ensureReady()
      if (typeof id !== 'string' || !id || typeof url !== 'string' || !url) throw downloadError('invalid_job', '下载任务缺少地址')
      if (scope && !id.startsWith(scope)) throw downloadError('invalid_job', '下载任务不属于当前页面')
      let job = jobs.get(id)
      const own = pending.get(id)
      if (own?.running) return own.promise
      const held = await jobLockHeld(id)
      if (held === true) throw downloadError('busy_elsewhere', '该任务正在另一个页面下载')
      if (!job) {
        // The job may belong to another tab that is still downloading it. Do not start a second writer against the
        // same chunks; tell the player which page owns it.
        let saved
        try { saved = await storage.get(id) } catch (error) { if (!degrade(error)) saved = undefined }
        if (saved) {
          if (saved.status === DOWNLOAD_STATUS.done) saved.status = DOWNLOAD_STATUS.ready
          const stale = !saved.updatedAt || now() - saved.updatedAt > 20_000
          if (!stale && saved.client && saved.client !== clientId
            && (saved.status === DOWNLOAD_STATUS.downloading || saved.status === DOWNLOAD_STATUS.queued)) {
            throw downloadError('busy_elsewhere', '该任务正在另一个页面下载')
          }
          job = { ...saved, client: clientId, live: saved.status !== DOWNLOAD_STATUS.ready }
          jobs.set(id, job)
        }
      }
      if (!job) {
        job = { id, url, label, kind, total, installer, loaded: 0, etag: null, status: DOWNLOAD_STATUS.queued, client: clientId, live: true, createdAt: now(), updatedAt: now() }
        jobs.set(id, job)
        await putJob(job)
        emit()
      } else {
        // A later start may know where the finished file belongs (the store knows the game id and icon). Persisting
        // it here is what lets the download center install the file without making the player search again.
        if (installer) job.installer = installer
        // A caller that knows the real size (the MRP catalog does) corrects a job saved by an earlier attempt whose
        // Content-Length came from a compressed cross-origin response.
        if (total) job.total = total
        job.url = url || job.url
        job.label = label || job.label
        job.kind = kind || job.kind
        if (job.status === DOWNLOAD_STATUS.ready) {
          if (job.loaded > 0) {
            const blob = await storage.blob(id).catch(() => null)
            if (blob && blob.size === job.loaded && (!job.total || blob.size === job.total)) {
              job.total = blob.size
              job.live = false
              await putJob(job).catch(() => {})
              const entry = pendingFor(id)
              entry.running = false
              entry.resolve({ blob, job: copy(job) })
              pending.delete(id)
              emit()
              return entry.promise
            }
          }
          // The stored chunks are gone or incomplete; a visible re-download is better than an install that fails.
          await discardChunks(job)
          job.status = DOWNLOAD_STATUS.queued
        }
        job.client = clientId
        job.live = true
        job.error = null
        const entry = pending.get(id)
        if (entry && !entry.running) {
          // Paused or interrupted earlier in this page: carry on from the stored bytes.
          entry.paused = false
          job.status = DOWNLOAD_STATUS.queued
          await putJob(job)
          enqueue(id)
          emit()
          return entry.promise
        }
        if (entry) {
          // A pause's abort may still be in flight. Ask the settled run to queue itself again instead of dropping
          // this start on the floor.
          if (entry.paused) {
            entry.paused = false
            entry.revive = true
          }
          return entry.promise
        }
      }
      const entry = pendingFor(id)
      job.status = DOWNLOAD_STATUS.queued
      await putJob(job)
      enqueue(id)
      emit()
      return entry.promise
    },
    async resume(id) {
      await ensureReady()
      const job = jobs.get(id)
      if (!job) throw downloadError('missing_job', '下载任务不存在')
      if (pending.get(id)?.running) return pending.get(id).promise
      if (job.status === DOWNLOAD_STATUS.ready && job.loaded > 0) {
        const blob = await storage.blob(id).catch(() => null)
        if (blob && blob.size === job.loaded && (!job.total || blob.size === job.total)) {
          return { blob, job: copy(job) }
        }
      }
      const entry = pendingFor(id)
      job.client = clientId
      job.live = true
      job.error = null
      job.status = DOWNLOAD_STATUS.queued
      if (storage) await putJob(job)
      enqueue(id)
      emit()
      return entry.promise
    },
    pause(id) {
      const job = jobs.get(id)
      if (!job) return
      const entry = pending.get(id)
      if (entry?.running) {
        entry.paused = true
        entry.controller?.abort()
      } else {
        const at = queue.indexOf(id)
        if (at >= 0) queue.splice(at, 1)
        setJob(job, { status: DOWNLOAD_STATUS.paused })
      }
    },
    async cancel(id) {
      const job = jobs.get(id)
      if (!job) return
      const entry = pending.get(id)
      if (entry) {
        entry.canceled = true
        entry.controller?.abort()
        entry.reject(downloadError('cancelled', '下载已取消'))
        pending.delete(id)
      }
      const at = queue.indexOf(id)
      if (at >= 0) queue.splice(at, 1)
      jobs.delete(id)
      if (storage) await storage.remove(id).catch(() => {})
      emit()
    },
    /** The caller has stored/consumed the finished bytes; only now may the chunks be deleted. */
    async ack(id) {
      const job = jobs.get(id)
      if (!job || job.status !== DOWNLOAD_STATUS.ready) return false
      const entry = pending.get(id)
      if (entry?.running) return false
      pending.delete(id)
      jobs.delete(id)
      if (storage) await storage.remove(id).catch(() => {})
      emit()
      return true
    },
    /** The stored bytes of a finished task, for installing from the download center after a refresh. */
    async readBlob(id) {
      await ensureReady()
      if (!storage) return null
      const job = jobs.get(id)
      if (job && job.status !== DOWNLOAD_STATUS.ready) return null
      return storage.blob(id).then((blob) => {
        if (!blob || !blob.size) return null
        if (job?.total && blob.size !== job.total) return null
        return blob
      }).catch(() => null)
    },
    async fetchBlob(config) {
      const { blob } = await api.start(config)
      return blob
    },
    async fetchArrayBuffer(config) {
      const blob = await api.fetchBlob(config)
      return blob.arrayBuffer()
    },
    async restore() {
      await ensureReady()
      return list()
    },
  }
  return api
}

let singleton

/** The page's queue. Without IndexedDB it still runs (visible progress, no resume), and says so. */
export function downloads() {
  if (!singleton) {
    let store = null
    if (typeof indexedDB !== 'undefined') {
      try { store = createIndexedDbStore() } catch (_) { store = null }
    }
    const runtimeFrame = (() => {
      try {
        return window.frameElement?.classList?.contains('runtimeFrame')
          && new URLSearchParams(window.location.search).get('runtime-frame') === '1'
      } catch (_) { return false }
    })()
    singleton = createDownloads({ store: store || createMemoryStore(), scope: runtimeFrame ? 'runtime:' : 'store:' })
  }
  return singleton
}
