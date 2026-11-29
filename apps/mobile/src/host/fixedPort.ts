// The page's storage (key schemes, theme, installed games, saves) belongs to its origin, port included: the app serves the
// page on the same loopback port at every launch, chosen once and kept in the app's own files.
import type { DeviceIdFiles } from './deviceId'

// Below the ports Android and iOS hand out by themselves (32768 and up).
const FIRST_PORT = 20000
const PORT_COUNT = 10000
const ATTEMPTS = 5

export type PortServer = {
  /** Serves the page on the port, 0 for any free one. */
  start(port: number): Promise<string>
  /** Whether this server itself listens. Android's reports a port another app holds as started; only this tells. */
  listening(): Promise<boolean>
  stop(): Promise<void>
}

async function storedPort(files: DeviceIdFiles, path: string): Promise<number | null> {
  // An unreadable file is an error, not a missing one: choosing another port would leave the page's data behind.
  if (!(await files.exists(path))) return null
  const port = Number((await files.readFile(path, 'utf8')).trim())
  return Number.isInteger(port) && port >= FIRST_PORT && port < FIRST_PORT + PORT_COUNT ? port : null
}

// The origin, null when the port is not this app's own: whoever answers there must never be shown. The server is asked,
// not the address, so a slow device is never taken for a taken port and no other app can answer for it.
async function serve(server: PortServer, port: number): Promise<string | null> {
  try {
    const origin = await server.start(port)
    if (await server.listening()) return origin
  } catch {
    // Not started.
  }
  await server.stop().catch(() => {})
  return null
}

async function serveAnywhere(server: PortServer): Promise<string> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const origin = await serve(server, 0)
    if (origin) return origin
  }
  throw new Error('本地服务启动失败，请重试。')
}

/**
 * The origin the page is served on. A chosen port that cannot be had this time is kept for later launches: this one runs
 * on any free port, without the page's data, and the next one has it back.
 */
export async function startOnFixedPort(server: PortServer, files: DeviceIdFiles, path: string, random: () => number = Math.random): Promise<string> {
  let port: number | null
  try {
    port = await storedPort(files, path)
  } catch {
    return serveAnywhere(server)
  }
  if (port !== null) return (await serve(server, port)) ?? serveAnywhere(server)
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    port = FIRST_PORT + Math.floor(random() * PORT_COUNT)
    const origin = await serve(server, port)
    if (!origin) continue
    await files.writeFile(path, String(port), 'utf8').catch(() => {})
    return origin
  }
  return serveAnywhere(server)
}

/** Runs the given work one after another, in the order it was asked for, whatever became of the work before. */
export function serially() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(work: () => Promise<T>): Promise<T> => {
    const result = last.then(work)
    last = result.catch(() => {})
    return result
  }
}
