// Installed games and saves live in IndexedDB, which a browser may evict under storage pressure. Asking for persistent
// storage is best effort: it is granted silently or not at all, and never blocks the app.
let asked = false

export function requestPersistentStorage() {
  if (asked) return Promise.resolve(false)
  asked = true
  try {
    const storage = globalThis.navigator?.storage
    if (!storage?.persist) return Promise.resolve(false)
    const already = storage.persisted ? storage.persisted() : Promise.resolve(false)
    return Promise.resolve(already)
      .then((yes) => yes || storage.persist())
      .then((yes) => Boolean(yes))
      .catch(() => false)
  } catch (_) {
    return Promise.resolve(false)
  }
}