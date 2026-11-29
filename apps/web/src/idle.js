// A download may take as long as it needs while data keeps coming; one that stands still is given up.
// The server may need 75 seconds for the first byte (its own limits for the source's pages and file).
export const IDLE_MS = 90_000

/** `signal` aborts after `ms` without `touch()`; `done()` ends the watch; `expired()`: it gave up. */
export function idleWatch(ms = IDLE_MS) {
  const controller = new AbortController()
  let timer
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), ms)
  }
  touch()
  return { signal: controller.signal, touch, done: () => clearTimeout(timer), expired: () => controller.signal.aborted }
}

/** Runs `download(watch)`; standing still for `ms` fails with a message for players. */
export async function withIdleWatch(download, ms) {
  const watch = idleWatch(ms)
  const expired = new Promise((_, reject) => watch.signal.addEventListener('abort', () => reject(new Error('下载超时，请检查网络后重试'))))
  try {
    return await Promise.race([download(watch), expired])
  } finally {
    watch.done()
  }
}

/** The response's body, watched. */
export async function readBlob(response, watch) {
  const type = response.headers.get('content-type') || ''
  if (!response.body) return response.blob()
  const reader = response.body.getReader()
  const chunks = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new Blob(chunks, { type })
    watch.touch()
    chunks.push(value)
  }
}
