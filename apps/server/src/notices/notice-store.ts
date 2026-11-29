import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '../reporting/report-store.js'
import type { Notice } from './notice.js'

const FILE = 'notices.json'

/**
 * All notices in one JSON file. The server is a single instance, so the file is read once and then served from memory;
 * every change is serialized and written atomically before it becomes visible.
 */
export class NoticeStore {
  private notices?: Notice[]
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string) {}

  private async load(): Promise<Notice[]> {
    if (this.notices) return this.notices
    let text: string
    try { text = await readFile(join(this.directory, FILE), 'utf8') } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return this.notices = []
    }
    // A damaged file fails loudly instead of being replaced by an empty list on the next write.
    const parsed: unknown = JSON.parse(text)
    if (!Array.isArray(parsed)) throw new Error(`${FILE} is not an array`)
    return this.notices = parsed as Notice[]
  }

  list(): Promise<Notice[]> {
    return this.serial(async () => structuredClone(await this.load()))
  }

  /** Runs `change` on a copy of the list and persists the copy; if `change` throws, nothing is written. */
  mutate<T>(change: (notices: Notice[]) => T): Promise<T> {
    return this.serial(async () => {
      const draft = structuredClone(await this.load())
      const result = change(draft)
      await mkdir(this.directory, { recursive: true })
      await writeAtomic(this.directory, FILE, `${JSON.stringify(draft, null, 2)}\n`)
      this.notices = draft
      return result
    })
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.tail.then(operation)
    this.tail = next.catch(() => {})
    return next
  }
}
