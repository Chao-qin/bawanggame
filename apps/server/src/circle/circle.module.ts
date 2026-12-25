import { All, Controller, Inject, Module, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { sendJson } from '../common/http-response.js'
import { readBody } from '../reporting/reporting.module.js'
import { authorId, CircleInputError, createComment, createPost, summarize, trim } from './circle.js'
import { CircleStore } from './circle-store.js'

const circleDirectory = () => resolve(process.env.CIRCLE_DIR || '.data/circle')

class CircleError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

const MAX_POSTS_LISTED = 60

/** Per-device limits: the feed is public, so one device cannot flood it. */
class Throttle {
  private seen = new Map<string, number[]>()
  constructor(private readonly rules: Record<'post' | 'comment' | 'like', { max: number; window: number }>) {}

  check(kind: 'post' | 'comment' | 'like', id: string) {
    const rule = this.rules[kind]
    const now = Date.now()
    const list = (this.seen.get(`${kind}:${id}`) || []).filter((at) => now - at < rule.window)
    if (list.length >= rule.max) throw new CircleError(429, 'too_fast')
    list.push(now)
    this.seen.set(`${kind}:${id}`, list)
  }
}

@Controller('api/circle')
class CircleController {
  private readonly throttle = new Throttle({
    post: { max: 3, window: 10 * 60_000 },
    comment: { max: 10, window: 10 * 60_000 },
    like: { max: 60, window: 60_000 },
  })

  constructor(@Inject(CircleStore) private readonly store: CircleStore) {}

  @All('*')
  async handle(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname.replace(/^\/api\/circle\/?/, '')
    const method = req.method ?? 'GET'
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      }).end()
      return
    }
    try {
      if (path === 'feed' && (method === 'GET' || method === 'HEAD')) return await this.feed(url, res)
      if (path === 'posts' && method === 'POST') return await this.create(req, res)
      const like = /^posts\/([^/]+)\/like$/.exec(path)
      if (like && method === 'POST') return await this.like(like[1], req, res)
      const comments = /^posts\/([^/]+)\/comments$/.exec(path)
      if (comments && method === 'GET') return await this.comments(comments[1], res)
      if (comments && method === 'POST') return await this.comment(comments[1], req, res)
      const post = /^posts\/([^/]+)$/.exec(path)
      if (post && method === 'DELETE') return await this.remove(post[1], req, res)
      sendJson(res, 404, { error: 'not_found' })
    } catch (error) {
      if (error instanceof CircleInputError) { sendJson(res, 400, { error: 'invalid', field: error.field }); return }
      if (error instanceof CircleError) { sendJson(res, error.status, { error: error.code }); return }
      sendJson(res, 503, { error: 'circle_unavailable' }, error)
    }
  }

  private async feed(url: URL, res: ServerResponse) {
    const viewer = (url.searchParams.get('viewer') || '').slice(0, 64)
    const limit = Math.min(MAX_POSTS_LISTED, Math.max(1, Number(url.searchParams.get('limit')) || 30))
    const posts = await this.store.list()
    posts.sort((a, b) => b.created_at.localeCompare(a.created_at))
    sendJson(res, 200, { v: 1, posts: posts.slice(0, limit).map((post) => summarize(post, viewer)) })
  }

  private async create(req: IncomingMessage, res: ServerResponse) {
    const body = await readBody(req, { limit: 16 * 1024 })
    if (!body || typeof body !== 'object') throw new CircleInputError('body')
    const input = body as Record<string, unknown>
    this.throttle.check('post', authorId(input.author))
    const post = createPost(input)
    await this.store.mutate((posts) => { posts.unshift(post); trim(posts) })
    sendJson(res, 201, summarize(post, post.author.id))
  }

  private async like(id: string, req: IncomingMessage, res: ServerResponse) {
    const body = await readBody(req, { limit: 4 * 1024 })
    if (!body || typeof body !== 'object') throw new CircleInputError('body')
    const client = authorId(body)
    this.throttle.check('like', client)
    const result = await this.store.mutate((posts) => {
      const post = posts.find((item) => item.id === id)
      if (!post) throw new CircleError(404, 'not_found')
      const at = post.likes.indexOf(client)
      if (at >= 0) post.likes.splice(at, 1)
      else post.likes.push(client)
      return { likes: post.likes.length, liked: at < 0 }
    })
    sendJson(res, 200, result)
  }

  private async comments(id: string, res: ServerResponse) {
    const post = (await this.store.list()).find((item) => item.id === id)
    if (!post) { sendJson(res, 404, { error: 'not_found' }); return }
    sendJson(res, 200, { v: 1, comments: post.comments })
  }

  private async comment(id: string, req: IncomingMessage, res: ServerResponse) {
    const body = await readBody(req, { limit: 8 * 1024 })
    if (!body || typeof body !== 'object') throw new CircleInputError('body')
    const input = body as Record<string, unknown>
    this.throttle.check('comment', authorId(input.author))
    const comment = createComment(input)
    const result = await this.store.mutate((posts) => {
      const post = posts.find((item) => item.id === id)
      if (!post) throw new CircleError(404, 'not_found')
      post.comments.push(comment)
      return { comment, comments: post.comments.length }
    })
    sendJson(res, 201, result)
  }

  private async remove(id: string, req: IncomingMessage, res: ServerResponse) {
    const body = await readBody(req, { limit: 4 * 1024 })
    if (!body || typeof body !== 'object') throw new CircleInputError('body')
    const client = authorId(body)
    await this.store.mutate((posts) => {
      const at = posts.findIndex((item) => item.id === id)
      if (at < 0) throw new CircleError(404, 'not_found')
      if (posts[at].author.id !== client) throw new CircleError(403, 'not_owner')
      posts.splice(at, 1)
    })
    sendJson(res, 200, { ok: true })
  }
}

@Module({
  controllers: [CircleController],
  providers: [{ provide: CircleStore, useFactory: () => new CircleStore(circleDirectory()) }],
})
export class CircleModule {}