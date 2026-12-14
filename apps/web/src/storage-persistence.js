// Installed games and saves live in IndexedDB, which a browser may evict under storage pressure. Asking for persistent
// storage is best effort: it is granted silently or not at all, and never blocks the app. An install is a stronger
// signal of use than page load, so the caller can ask again after a successful install.
let pending = null

export function requestPersistentStorage() {
  if (pending) return pending
  try {
    const storage = globalThis.navigator?.storage
    if (!storage?.persist) return Promise.resolve(false)
    const already = storage.persisted ? storage.persisted() : Promise.resolve(false)
    pending = Promise.resolve(already)
      .then((yes) => yes || storage.persist())
      .then((yes) => Boolean(yes))
      .catch(() => false)
      .finally(() => { pending = null })
    return pending
  } catch (_) {
    return Promise.resolve(false)
  }
}