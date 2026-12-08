import { randomUUID } from 'node:crypto'

export type NoticeKind = 'release' | 'announcement'
export type NoticeDisplay = 'popup' | 'banner'
export type NoticeStatus = 'draft' | 'published' | 'archived'

export interface Notice {
  id: string
  kind: NoticeKind
  title: string
  body: string
  url?: string
  link_text?: string
  version?: string
  download_url?: string
  display: NoticeDisplay
  status: NoticeStatus
  start?: string
  end?: string
  created_at: string
  updated_at: string
  published_at?: string
}

export const TITLE_MAX = 80
export const BODY_MAX = 4000
export const LINK_TEXT_MAX = 12
const VERSION = /^\d+(\.\d+)*$/

/** Rejected admin input; the controller answers 400 and names the field. */
export class NoticeInputError extends Error {
  constructor(readonly field: string) { super(`Invalid notice field: ${field}`); this.name = 'NoticeInputError' }
}

// Lengths count characters as people see them, so an emoji is one, not two UTF-16 units.
const length = (text: string) => [...text].length
export const truncate = (text: string, max: number) => length(text) > max ? [...text].slice(0, max).join('') : text

/** `v1.2.0` and `1.2.0` both name version `1.2.0`; anything else (pre-release suffixes included) is not a version. */
export function normalizeVersion(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const version = value.trim().replace(/^v/i, '')
  return VERSION.test(version) ? version : undefined
}

export function compareVersions(a: string, b: string) {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference) return difference
  }
  return 0
}

export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try { return new URL(value).protocol === 'https:' ? value : undefined } catch { return undefined }
}

const EDITABLE = ['title', 'body', 'url', 'link_text', 'download_url', 'display', 'start', 'end'] as const
type Editable = Pick<Notice, typeof EDITABLE[number]>

// An empty string or null clears an optional field, so the admin form can send every field it shows.
const cleared = (value: unknown) => value === null || value === ''

function time(field: string, value: unknown) {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN
  if (Number.isNaN(parsed)) throw new NoticeInputError(field)
  return new Date(parsed).toISOString()
}

/** Applies the editable fields present in `input` to `notice`, validating each against its kind. */
function applyEdits(notice: Notice, input: Record<string, unknown>) {
  const next: Notice & Partial<Editable> = { ...notice }
  for (const field of EDITABLE) {
    if (!(field in input)) continue
    const value = input[field]
    if (field === 'title') {
      if (typeof value !== 'string' || !value.trim() || length(value.trim()) > TITLE_MAX) throw new NoticeInputError(field)
      next.title = value.trim()
    } else if (field === 'body') {
      if (typeof value !== 'string' || length(value) > BODY_MAX) throw new NoticeInputError(field)
      next.body = value
    } else if (field === 'display') {
      if (value !== 'popup' && value !== 'banner') throw new NoticeInputError(field)
      // A new version is always announced in a popup.
      if (notice.kind === 'release' && value !== 'popup') throw new NoticeInputError(field)
      next.display = value
    } else if (cleared(value)) {
      delete next[field]
    } else if (field === 'link_text') {
      // Only an announcement has a detail link to label; a release's action text is fixed per platform.
      if (notice.kind !== 'announcement' || typeof value !== 'string' || length(value.trim()) > LINK_TEXT_MAX) throw new NoticeInputError(field)
      // Whitespace cannot be a label, so it clears the field like an empty value and the default takes over.
      if (!value.trim()) delete next.link_text
      else next.link_text = value.trim()
    } else if (field === 'url' || field === 'download_url') {
      const allowed = field === 'url' ? notice.kind === 'announcement' : notice.kind === 'release'
      const url = httpsUrl(value)
      if (!allowed || !url) throw new NoticeInputError(field)
      next[field] = url
    } else {
      next[field] = time(field, value)
    }
  }
  if (next.start && next.end && next.start >= next.end) throw new NoticeInputError('end')
  return next
}

function asObject(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new NoticeInputError('body')
  return input as Record<string, unknown>
}

/** Builds a draft from admin input. The caller checks that a release's version is not taken. */
export function createNotice(input: unknown, now: Date): Notice {
  const fields = asObject(input)
  const kind = fields.kind
  if (kind !== 'release' && kind !== 'announcement') throw new NoticeInputError('kind')
  const version = kind === 'release' ? normalizeVersion(fields.version) : undefined
  if (kind === 'release' && !version) throw new NoticeInputError('version')
  const stamp = now.toISOString()
  const base: Notice = {
    id: randomUUID(), kind, title: '', body: '', display: 'popup', status: 'draft', created_at: stamp, updated_at: stamp,
    ...(version ? { version } : {}),
  }
  if (!('title' in fields)) throw new NoticeInputError('title')
  return applyEdits(base, fields)
}

export function editNotice(notice: Notice, input: unknown, now: Date): Notice {
  return { ...applyEdits(notice, asObject(input)), updated_at: now.toISOString() }
}

const active = (notice: Notice, now: string) => notice.status === 'published'
  && (!notice.start || notice.start <= now) && (!notice.end || now < notice.end)

/** The public feed: published, in-window content only, without status, timestamps or other internal fields. */
export function publicFeed(notices: Notice[], now: Date) {
  const instant = now.toISOString()
  const live = notices.filter(notice => active(notice, instant))
  const latest = live
    .filter(notice => notice.kind === 'release' && notice.version)
    .reduce<Notice | undefined>((best, notice) => !best || compareVersions(notice.version!, best.version!) > 0 ? notice : best, undefined)
  return {
    v: 1,
    release: latest
      ? { id: latest.id, version: latest.version, title: latest.title, body: latest.body, download_url: latest.download_url, published_at: latest.published_at }
      : null,
    notices: live
      .filter(notice => notice.kind === 'announcement')
      .sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
      .slice(0, 10)
      .map(notice => ({ id: notice.id, title: notice.title, body: notice.body, url: notice.url, link_text: notice.link_text, display: notice.display, published_at: notice.published_at })),
  }
}
