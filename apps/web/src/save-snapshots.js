// Import pre-snapshots outlive the page. An import can be interrupted by a reload, a crash or a phone call; the
// snapshot taken before the first write is what makes the partial result reversible. The package is stored as-is in
// its own IndexedDB database, never as a second source of truth for live save slots.
export const IMPORT_SNAPSHOT_DB = 'xiaochao.save-imports'
export const IMPORT_SNAPSHOT_STORE = 'snapshots'
export const IMPORT_SNAPSHOT_KEEP = 3

let databasePromise = null

function database() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('本机存储不可用'))
  if (databasePromise) return databasePromise
  const opening = new Promise((resolve, reject) => {
    let request
    try {
      request = indexedDB.open(IMPORT_SNAPSHOT_DB, 1)
    } catch (error) {
      reject(error)
      return
    }
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains(IMPORT_SNAPSHOT_STORE)
        ? request.transaction.objectStore(IMPORT_SNAPSHOT_STORE)
        : request.result.createObjectStore(IMPORT_SNAPSHOT_STORE, { keyPath: 'id' })
      if (!store.indexNames.contains('at')) store.createIndex('at', 'at')
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        if (databasePromise === opening) databasePromise = null
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error || new Error('无法打开导入快照'))
    request.onblocked = () => reject(new Error('导入快照正被其他页面占用'))
  })
  databasePromise = opening
  opening.catch(() => { if (databasePromise === opening) databasePromise = null })
  return opening
}

function run(mode, operation) {
  return database().then((db) => new Promise((resolve, reject) => {
    let request
    try {
      const tx = db.transaction(IMPORT_SNAPSHOT_STORE, mode)
      request = operation(tx.objectStore(IMPORT_SNAPSHOT_STORE))
      tx.oncomplete = () => resolve(request?.result)
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('导入快照操作失败'))
    } catch (error) {
      reject(error)
    }
  }))
}

export function snapshotId(at = Date.now(), random = Math.random().toString(36).slice(2, 8)) {
  return `${at}-${random}`
}

/** Stores a package as the rollback point and keeps only the newest few. */
export async function saveImportSnapshot(pkg, { at = Date.now(), created = [] } = {}) {
  if (pkg && pkg.format !== 'xiaochao-save-package') throw new Error('导入快照不是存档包')
  if (!pkg && !(Array.isArray(created) && created.length)) throw new Error('导入快照没有可回滚的内容')
  const record = { id: snapshotId(at), at, package: pkg, created: Array.isArray(created) ? created : [] }
  await run('readwrite', (store) => store.put(record))
  const rows = await run('readonly', (store) => store.index('at').getAll())
  await Promise.all((rows || []).sort((a, b) => b.at - a.at).slice(IMPORT_SNAPSHOT_KEEP)
    .map((row) => run('readwrite', (store) => store.delete(row.id))))
  return record
}

export async function latestImportSnapshot() {
  const rows = await run('readonly', (store) => store.index('at').getAll())
  return (rows || []).filter((row) => row?.package || row?.created?.length).sort((a, b) => b.at - a.at)[0] || null
}

export async function removeImportSnapshot(id) {
  if (!id) return
  return run('readwrite', (store) => store.delete(id))
}