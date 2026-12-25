import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '../reporting/report-store.js'
import type { CirclePost } from './circle.js'

const FILE = 'circle.json'

/** All posts in one JSON file. Reads happen once, writes are serialized and atomic. */
export class CircleStore {
  private posts?: CirclePost[]
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string) {}

  private async load(): Promise<CirclePost[]> {
    if (this.posts) return this.posts
    let content: string
    try { content = await readFile(join(this.directory, FILE), 'utf8') } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return this.posts = []
    }
    const parsed: unknown = JSON.parse(content)
    if (!Array.isArray(parsed)) throw new Error(`${FILE} is not an array`)
    return this.posts = parsed as CirclePost[]
  }

  list(): Promise<CirclePost[]> {
    return this.serial(async () => structuredClone(await this.load()))
  }

  mutate<T>(change: (posts: CirclePost[]) => T): Promise<T> {
    return this.serial(async () => {
      const draft = structuredClone(await this.load())
      const result = change(draft)
      await mkdir(this.directory, { recursive: true })
      await writeAtomic(this.directory, FILE, `${JSON.stringify(draft, null, 2)}\n`)
      this.posts = draft
      return result
    })
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.tail.then(operation)
    this.tail = next.catch(() => {})
    return next
  }
}