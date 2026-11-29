// The page's storage (key schemes, theme, installed games, saves) belongs to its origin, port included: the app serves the
// page on the same loopback port at every launch, chosen once and kept in the app's own files.
import { randomUuid, type DeviceIdFiles } from './deviceId'

// Below the ports Android and iOS hand out by themselves (32768 and up).
const FIRST_PORT = 20000
const PORT_COUNT = 10000

export type PortServer = {
  /** Serves the page on the port, 0 for any free one. */
  start(port: number): Promise<string>
  stop(): Promise<void>
}

export type PortProbe = {
  /** Puts a file into what the server serves; null where that cannot be written (iOS serves the app bundle). */
  write: ((name: string, text: string) => Promise<void>) | null
  remove(name: string): Promise<void>
  /** The body of a served file. */
  read(url: string): Promise<string>
}

async function storedPort(files: DeviceIdFiles, path: string): Promise<number | null> {
  // An unreadable file is an error, not a missing one: choosing another port would leave the page's data behind.
  if (!(await files.exists(path))) return null
  const port = Number((await files.readFile(path, 'utf8')).trim())
  return Number.isInteger(port) && port >= FIRST_PORT && port < FIRST_PORT + PORT_COUNT ? port : null
}

// Android's server reports a port another app holds as started: only an answer it alone can give proves it is ours.
async function answers(origin: string, probe: PortProbe, random: () => number): Promise<boolean> {
  if (!probe.write) return true
  const token = randomUuid(random)
  const name = `port-check-${token}.txt`
  try {
    await probe.write(name, token)
    return (await probe.read(`${origin}/${name}`)).trim() === token
  } catch {
    return false
  } finally {
    await probe.remove(name).catch(() => {})
  }
}

/**
 * The origin the page is served on. A chosen port that cannot be had this time is kept for later launches: this one runs
 * on any free port, without the page's data, and the next one has it back.
 */
export async function startOnFixedPort(server: PortServer, files: DeviceIdFiles, path: string, probe: PortProbe, random: () => number = Math.random): Promise<string> {
  const serve = async (port: number) => {
    const origin = await server.start(port).catch(() => null)
    if (origin && await answers(origin, probe, random)) return origin
    await server.stop().catch(() => {})
    return null
  }
  let port: number | null
  try {
    port = await storedPort(files, path)
  } catch {
    return server.start(0)
  }
  if (port !== null) return (await serve(port)) ?? server.start(0)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    port = FIRST_PORT + Math.floor(random() * PORT_COUNT)
    const origin = await serve(port)
    if (!origin) continue
    await files.writeFile(path, String(port), 'utf8').catch(() => {})
    return origin
  }
  return server.start(0)
}
