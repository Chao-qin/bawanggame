import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '../reporting/report-store.js'
import { normalizeRecord } from './account.js'
import type { AccountRecord } from './account.js'

const FILE = 'accounts.json'

/** Accounts in one JSON file: read once, then every change is serialized and written atomically. */
export class AccountStore {
  private accounts?: AccountRecord[]
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string) {}

  private async load(): Promise<AccountRecord[]> {
    if (this.accounts) return this.accounts
    let content: string
    try { content = await readFile(join(this.directory, FILE), 'utf8') } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return this.accounts = []
    }
    const parsed: unknown = JSON.parse(content)
    if (!Array.isArray(parsed)) throw new Error(`${FILE} is not an array`)
    // Records written before usernames existed keep their session token; normalizing here means every caller sees
    // the same shape (and the next write persists it).
    return this.accounts = parsed.map((item) => normalizeRecord(item as Partial<AccountRecord>))
  }

  list(): Promise<AccountRecord[]> {
    return this.serial(async () => structuredClone(await this.load()))
  }

  mutate<T>(change: (accounts: AccountRecord[]) => T): Promise<T> {
    return this.serial(async () => {
      const draft = structuredClone(await this.load())
      const result = change(draft)
      await mkdir(this.directory, { recursive: true })
      await writeAtomic(this.directory, FILE, `${JSON.stringify(draft, null, 2)}\n`)
      this.accounts = draft
      return result
    })
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.tail.then(operation)
    this.tail = next.catch(() => {})
    return next
  }
}