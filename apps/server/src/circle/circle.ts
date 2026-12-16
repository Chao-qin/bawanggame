import { randomUUID } from 'node:crypto'

/** 游戏圈: a small, local-first feed. One JSON file, no accounts, the device id is the author key. */

export interface CircleAuthor {
  id: string
  name: string
  avatar?: string
}

export interface CircleGame {
  key: string
  name: string
  icon?: string
}

export interface CircleComment {
  id: string
  author: CircleAuthor
  text: string
  created_at: string
}

export interface CirclePost {
  id: string
  author: CircleAuthor
  text: string
  game?: CircleGame
  created_at: string
  likes: string[]
  comments: CircleComment[]
}

export const TEXT_MAX = 400
export const COMMENT_MAX = 200
export const NAME_MAX = 24
export const POSTS_MAX = 300
const ID = /^[A-Za-z0-9._:-]{6,64}$/
const AVATAR = /^[a-z-]{2,16}$/

export class CircleInputError extends Error {
  constructor(readonly field: string) { super(`Invalid circle field: ${field}`); this.name = 'CircleInputError' }
}

const length = (text: string) => [...text].length
// Newlines survive; other control characters and zero-width marks do not.
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f]/g, '')

function text(field: string, value: unknown, max: number, { optional = false } = {}) {
  if (value == null && optional) return ''
  if (typeof value !== 'string') throw new CircleInputError(field)
  const trimmed = clean(value).replace(/[ \t]+\n/g, '\n').trim()
  if (!trimmed) { if (optional) return ''; throw new CircleInputError(field) }
  if (length(trimmed) > max) throw new CircleInputError(field)
  return trimmed
}

export function normalizeAuthor(value: unknown): CircleAuthor {
  if (!value || typeof value !== 'object') throw new CircleInputError('author')
  const input = value as Record<string, unknown>
  if (typeof input.id !== 'string' || !ID.test(input.id)) throw new CircleInputError('author.id')
  const name = text('author.name', input.name, NAME_MAX)
  const avatar = typeof input.avatar === 'string' && AVATAR.test(input.avatar) ? input.avatar : undefined
  return { id: input.id, name, ...(avatar ? { avatar } : {}) }
}

export function normalizeGame(value: unknown): CircleGame | undefined {
  if (value == null) return undefined
  if (typeof value !== 'object') throw new CircleInputError('game')
  const input = value as Record<string, unknown>
  const key = text('game.key', input.key, 200)
  const name = text('game.name', input.name, 80)
  const icon = typeof input.icon === 'string' && /^(https?:\/\/|\/)/.test(input.icon) ? input.icon.slice(0, 500) : undefined
  return { key, name, ...(icon ? { icon } : {}) }
}

export function createPost(input: Record<string, unknown>): CirclePost {
  const author = normalizeAuthor(input.author)
  const body = text('text', input.text, TEXT_MAX)
  const game = normalizeGame(input.game)
  return {
    id: randomUUID(),
    author,
    text: body,
    ...(game ? { game } : {}),
    created_at: new Date().toISOString(),
    likes: [],
    comments: [],
  }
}

export function createComment(input: Record<string, unknown>): CircleComment {
  return {
    id: randomUUID(),
    author: normalizeAuthor(input.author),
    text: text('text', input.text, COMMENT_MAX),
    created_at: new Date().toISOString(),
  }
}

export function authorId(value: unknown) {
  if (!value || typeof value !== 'object') throw new CircleInputError('author')
  const input = value as Record<string, unknown>
  if (typeof input.id !== 'string' || !ID.test(input.id)) throw new CircleInputError('author.id')
  return input.id
}

/** What the feed renders: counts plus whether this viewer liked it, never the raw like list. */
export function summarize(post: CirclePost, viewer = '') {
  return {
    id: post.id,
    author: post.author,
    text: post.text,
    game: post.game,
    created_at: post.created_at,
    likes: post.likes.length,
    liked: Boolean(viewer) && post.likes.includes(viewer),
    comments: post.comments.length,
    mine: Boolean(viewer) && post.author.id === viewer,
  }
}

/** Keeps the newest posts only, so one file cannot grow without bound. */
export function trim(posts: CirclePost[]) {
  return posts.length > POSTS_MAX ? posts.slice(0, POSTS_MAX) : posts
}