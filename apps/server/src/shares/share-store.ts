import { randomBytes } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '../reporting/report-store.js'
import { normalizeShareRoute } from './share-route.js'

export interface ShareLink {
  code: string
  route: string
  created_at: string
}

const FILE = 'share-links.json'
// Crockford base32: no I/L/O/U, so a code read aloud or typed from a screenshot cannot be ambiguous.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 7
const CODE = /^[0-9A-HJKMNP-TV-Z]{7}$/
export const MAX_SHARE_LINKS = 10_000

/** A 7-character code over 32 symbols; 256 is a multiple of 32, so masking one random byte is unbiased. */
export function createShareCode(bytes: (length: number) => Buffer = randomBytes) {
  const random = bytes(CODE_LENGTH)
  let code = ''
  for (let index = 0; index < CODE_LENGTH; index += 1) code += ALPHABET[random[index] & 31]
  return code
}

function entry(value: unknown): ShareLink {
  if (!value || typeof value !== 'object') throw new Error(`${FILE} has an invalid entry`)
  const { code, route, created_at: createdAt } = value as Partial<ShareLink>
  if (typeof code !== 'string' || !CODE.test(code)) throw new Error(`${FILE} has an invalid code`)
  if (typeof route !== 'string' || typeof createdAt !== 'string') throw new Error(`${FILE} has an invalid entry`)
  return { code, route: normalizeShareRoute(route), created_at: createdAt }
}

/**
 * One JSON file holds every short link. The server is a single instance, so the file is read once and served from
 * memory; every change is serialized, written atomically and only then becomes visible. A damaged file fails loudly
 * instead of being replaced by an empty list on the next share.
 */
export class ShareLinkStore {
  private links?: ShareLink[]
  private byCode = new Map<string, ShareLink>()
  private byRoute = new Map<string, ShareLink>()
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string, private readonly maxLinks = MAX_SHARE_LINKS) {}

  private index(links: ShareLink[]) {
    this.byCode = new Map(links.map((link) => [link.code, link]))
    this.byRoute = new Map(links.map((link) => [link.route, link]))
    this.links = links
  }

  private async load(): Promise<ShareLink[]> {
    if (this.links) return this.links
    let text: string
    try {
      text = await readFile(join(this.directory, FILE), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      this.index([])
      return this.links!
    }
    const parsed: unknown = JSON.parse(text)
    if (!Array.isArray(parsed)) throw new Error(`${FILE} is not an array`)
    // One edited or legacy entry must not disable every short link. Invalid entries are skipped in memory and dropped
    // by the next successful write; the file itself is never rewritten just because it was read.
    const links: ShareLink[] = []
    parsed.forEach((value, index) => {
      try {
        links.push(entry(value))
      } catch (error) {
        process.stderr.write(`Skipping invalid share link entry ${index}: ${error instanceof Error ? error.message : String(error)}\n`)
      }
    })
    this.index(links)
    return links
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.tail.then(operation)
    this.tail = next.catch(() => {})
    return next
  }

  private async persist(links: ShareLink[]) {
    await mkdir(this.directory, { recursive: true })
    await writeAtomic(this.directory, FILE, `${JSON.stringify(links, null, 2)}\n`)
    this.index(links)
  }

  resolve(code: string): Promise<ShareLink | undefined> {
    return this.serial(async () => {
      await this.load()
      const normalized = String(code || '').trim().toUpperCase()
      const link = CODE.test(normalized) ? this.byCode.get(normalized) : undefined
      return link ? { ...link } : undefined
    })
  }

  /** The code a route already has, without creating one. Repeated prewarm/open requests must not spend the write budget. */
  find(route: string): Promise<ShareLink | undefined> {
    return this.serial(async () => {
      await this.load()
      const link = this.byRoute.get(route)
      return link ? { ...link } : undefined
    })
  }

  /** Creates a code for `route`, or reuses the code an earlier share of the same route already has. */
  create(route: string): Promise<ShareLink> {
    return this.serial(async () => {
      const links = await this.load()
      const existing = this.byRoute.get(route)
      if (existing) return { ...existing }

      let code = createShareCode()
      while (this.byCode.has(code)) code = createShareCode()
      const link: ShareLink = { code, route, created_at: new Date().toISOString() }
      const next = [...links, link]
      // Oldest links go first when the cap is reached. The routes remain reachable without a short code through the
      // original long address, so eviction never breaks the self-healing share contract.
      while (next.length > this.maxLinks) next.shift()
      await this.persist(next)
      return { ...link }
    })
  }
}
