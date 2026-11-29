import { startOnFixedPort, type PortProbe, type PortServer } from './fixedPort'

function setup({ saved, taken = [], rejects = [], unreadable = false, writable = true }: { saved?: string; taken?: number[]; rejects?: number[]; unreadable?: boolean; writable?: boolean } = {}) {
  const disk: Record<string, string> = saved === undefined ? {} : { '/port': saved }
  const served: Record<string, string> = {}
  const started: number[] = []
  let running = 0
  const server: PortServer = {
    start: async (port) => {
      started.push(port)
      if (running) throw new Error('still running')
      if (rejects.includes(port)) throw new Error('bind failed')
      running = port || 45678
      return `http://localhost:${running}`
    },
    stop: async () => { running = 0 },
  }
  const probe: PortProbe = {
    write: writable ? async (name, text) => { served[name] = text } : null,
    remove: async (name) => { delete served[name] },
    // Another app answers on a taken port.
    read: async (url) => (taken.some((port) => url.includes(`:${port}/`)) ? '<html>' : served[url.split('/').pop()!] ?? ''),
  }
  const files = {
    exists: async (path: string) => path in disk || unreadable,
    readFile: async (path: string) => { if (unreadable) throw new Error('EIO'); return disk[path] },
    writeFile: async (path: string, contents: string) => { disk[path] = contents },
  }
  let seed = 0
  const random = () => { seed = (seed * 16807 + 12345) % 2147483647; return seed / 2147483647 }
  return { disk, served, started, start: () => startOnFixedPort(server, files, '/port', probe, random), stop: server.stop }
}

describe('startOnFixedPort', () => {
  it('chooses a port once and serves every later launch on it', async () => {
    const app = setup()
    const origin = await app.start()
    const port = Number(app.disk['/port'])
    expect(port).toBeGreaterThanOrEqual(20000)
    expect(port).toBeLessThan(30000)
    expect(origin).toBe(`http://localhost:${port}`)
    await app.stop()
    expect(await app.start()).toBe(origin)
    expect(app.served).toEqual({})
  })

  it('never shows a page another app serves on its port, and keeps the port for later launches', async () => {
    const app = setup({ saved: '23456', taken: [23456] })
    expect(await app.start()).toBe('http://localhost:45678')
    expect(app.disk['/port']).toBe('23456')
  })

  it('keeps the port when it cannot be bound or its file cannot be read this time', async () => {
    const busy = setup({ saved: '23456', rejects: [23456] })
    expect(await busy.start()).toBe('http://localhost:45678')
    expect(busy.disk['/port']).toBe('23456')
    const unreadable = setup({ unreadable: true })
    expect(await unreadable.start()).toBe('http://localhost:45678')
    expect(unreadable.disk).toEqual({})
  })

  it('replaces a damaged port, and tries another one when the first choice is taken', async () => {
    const damaged = setup({ saved: '80' })
    await damaged.start()
    expect(Number(damaged.disk['/port'])).toBeGreaterThanOrEqual(20000)
    const first = Number(damaged.disk['/port'])
    const again = setup({ rejects: [first] })
    await again.start()
    expect(again.started[0]).toBe(first)
    expect(Number(again.disk['/port'])).not.toBe(first)
  })

  it('trusts a started server where the served files are read-only', async () => {
    const app = setup({ saved: '23456', writable: false, taken: [23456] })
    expect(await app.start()).toBe('http://localhost:23456')
  })
})
