import { serially, startOnFixedPort, type PortServer } from './fixedPort'

/** `taken`: ports another app holds, which Android's server reports as started; `rejects`: ports iOS's refuses. */
function setup({ saved, taken = [], rejects = [], unreadable = false, slow = 0 }: { saved?: string; taken?: number[]; rejects?: number[]; unreadable?: boolean; slow?: number } = {}) {
  const disk: Record<string, string> = saved === undefined ? {} : { '/port': saved }
  const started: number[] = []
  let running = 0
  let nextFree = 45678
  const server: PortServer = {
    start: async (wanted) => {
      if (running) throw new Error('still running')
      const port = wanted || nextFree++
      started.push(port)
      if (rejects.includes(port)) throw new Error('bind failed')
      running = port
      return `http://localhost:${port}`
    },
    listening: async () => {
      if (slow) await new Promise((resolve) => { setTimeout(() => resolve(undefined), slow) })
      return !taken.includes(running)
    },
    stop: async () => { running = 0 },
  }
  const files = {
    exists: async (path: string) => path in disk || unreadable,
    readFile: async (path: string) => { if (unreadable) throw new Error('EIO'); return disk[path] },
    writeFile: async (path: string, contents: string) => { disk[path] = contents },
  }
  let seed = 0
  const random = () => { seed = (seed * 16807 + 12345) % 2147483647; return seed / 2147483647 }
  return { disk, started, start: () => startOnFixedPort(server, files, '/port', random), stop: server.stop }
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
  })

  it('a slow device keeps its port, however long the answer takes', async () => {
    jest.useFakeTimers()
    try {
      const origin = setup({ saved: '23456', slow: 120_000 }).start()
      await jest.advanceTimersByTimeAsync(120_000)
      expect(await origin).toBe('http://localhost:23456')
    } finally {
      jest.useRealTimers()
    }
  })

  it('never shows what another app serves on its port, and keeps the port for later launches', async () => {
    const app = setup({ saved: '23456', taken: [23456] })
    expect(await app.start()).toBe('http://localhost:45678')
    expect(app.disk['/port']).toBe('23456')
  })

  it('checks the port it falls back to as well', async () => {
    expect(await setup({ saved: '23456', taken: [23456, 45678, 45679] }).start()).toBe('http://localhost:45680')
    await expect(setup({ saved: '23456', taken: [23456, 45678, 45679, 45680, 45681, 45682] }).start()).rejects.toThrow('启动失败')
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
    const first = Number(damaged.disk['/port'])
    expect(first).toBeGreaterThanOrEqual(20000)
    const again = setup({ taken: [first] })
    await again.start()
    expect(again.started[0]).toBe(first)
    expect(Number(again.disk['/port'])).not.toBe(first)
  })
})

describe('serially', () => {
  it('a start, stop and start asked for at once run one after another, also after a failure', async () => {
    const run = serially()
    const log: string[] = []
    const work = (name: string, fail = false) => async () => {
      log.push(`${name} begins`)
      await Promise.resolve()
      if (fail) throw new Error(name)
      log.push(`${name} ends`)
    }
    await Promise.allSettled([run(work('start', true)), run(work('stop')), run(work('start again'))])
    expect(log).toEqual(['start begins', 'stop begins', 'stop ends', 'start again begins', 'start again ends'])
  })
})
