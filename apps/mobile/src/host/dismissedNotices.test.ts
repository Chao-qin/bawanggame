import type { DeviceIdFiles } from './deviceId'
import { cleanDismissed, dismissedNotices, MAX_DISMISSED } from './dismissedNotices'

function memoryFiles(initial: Record<string, string> = {}, { failWrite = false, failRead = false } = {}) {
  const store = { ...initial }
  const files: DeviceIdFiles = {
    exists: async (path) => path in store,
    readFile: async (path) => {
      if (failRead) throw new Error('read failed')
      return store[path]
    },
    writeFile: async (path, contents) => {
      if (failWrite) throw new Error('disk full')
      store[path] = contents
    },
  }
  return { files, store }
}

const PATH = '/data/dismissed-notices.json'

describe('dismissed notices', () => {
  it('keeps string IDs only, most recent last, without duplicates and within the bound', () => {
    expect(cleanDismissed(['a', 1, '', 'b', 'a', null])).toEqual(['b', 'a'])
    expect(cleanDismissed('a')).toEqual([])
    expect(cleanDismissed(Array.from({ length: 60 }, (_, i) => `n${i}`))).toHaveLength(MAX_DISMISSED)
  })

  it('a list saved in one launch is what the next launch hands the page', async () => {
    const { files, store } = memoryFiles()
    const first = dismissedNotices(files, PATH)
    expect(await first.load()).toEqual([])
    await first.save(['r1', 'a'])
    expect(JSON.parse(store[PATH])).toEqual(['r1', 'a'])

    expect(await dismissedNotices(files, PATH).load()).toEqual(['r1', 'a'])
  })

  it('a restart within a launch hands the page the latest list, even before the write lands', async () => {
    const { files } = memoryFiles({ [PATH]: '["r1"]' })
    const store = dismissedNotices(files, PATH)
    expect(await store.load()).toEqual(['r1'])
    const saving = store.save(['r1', 'a'])
    expect(await store.load()).toEqual(['r1', 'a'])
    await saving
  })

  it('writes in the order the page posted them', async () => {
    const written: string[] = []
    let releaseFirst = () => {}
    const files: DeviceIdFiles = {
      exists: async () => false,
      readFile: async () => '',
      writeFile: (_path, contents) => {
        if (!written.length && contents === '["a"]') return new Promise((resolve) => { releaseFirst = () => { written.push(contents); resolve() } })
        written.push(contents)
        return Promise.resolve()
      },
    }
    const store = dismissedNotices(files, PATH)
    const first = store.save(['a'])
    const second = store.save(['a', 'b'])
    await Promise.resolve()
    releaseFirst()
    await Promise.all([first, second])
    expect(written).toEqual(['["a"]', '["a","b"]'])
  })

  it('an unreadable file or a failed write never breaks the app', async () => {
    expect(await dismissedNotices(memoryFiles({ [PATH]: 'not json' }).files, PATH).load()).toEqual([])
    expect(await dismissedNotices(memoryFiles({ [PATH]: '[]' }, { failRead: true }).files, PATH).load()).toEqual([])
    const failing = dismissedNotices(memoryFiles({}, { failWrite: true }).files, PATH)
    await expect(failing.save(['a'])).resolves.toBeUndefined()
    await expect(failing.save(['a', 'b'])).resolves.toBeUndefined()
  })
})
