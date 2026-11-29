// The browser's storage, which can be blocked: then even naming it throws. A store that cannot be used reads as empty and
// refuses writes, so a caller that has to report a failed save still sees one.
const blocked = Object.freeze({
  getItem: () => null,
  setItem: () => { throw new Error('storage is blocked') },
  removeItem: () => {},
})

/** localStorage (or sessionStorage), or the store that refuses everything. */
export function browserStorage(name = 'localStorage', win = globalThis) {
  try { return win[name] || blocked } catch { return blocked }
}

export function readText(key, name) {
  try { return browserStorage(name).getItem(key) } catch { return null }
}

/** Whether it was saved. */
export function writeText(key, value, name) {
  try {
    browserStorage(name).setItem(key, value)
    return true
  } catch { return false }
}
