// 游戏圈 client: a same-origin JSON API. The device identity is the author; there is no login.
import { authorOf, readIdentity } from './identity.js'

const BASE = '/api/circle'

async function call(path, { method = 'GET', body } = {}) {
  let response
  try {
    response = await fetch(BASE + path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch {
    throw new Error('网络不可用，请稍后重试')
  }
  if (response.status === 204) return null
  let payload = null
  try { payload = await response.json() } catch {}
  if (!response.ok) {
    if (response.status === 429) throw new Error('发得太快了，稍等一下再试')
    if (response.status === 404) throw new Error('这条内容已经不在了')
    if (response.status === 403) throw new Error('只能处理自己发布的内容')
    const field = payload?.field
    if (field === 'text') throw new Error('内容长度不符合要求')
    if (field?.startsWith('author')) throw new Error('本机身份无效，刷新生效')
    throw new Error('游戏圈暂时不可用')
  }
  return payload
}

export function fetchFeed({ viewer = readIdentity().id, limit = 30, signal } = {}) {
  const params = new URLSearchParams({ limit: String(limit) })
  if (viewer) params.set('viewer', viewer)
  return call(`/feed?${params}`, { signal }).then((payload) => payload?.posts || [])
}

export function publishPost(text, game) {
  return call('/posts', { method: 'POST', body: { author: authorOf(), text, ...(game ? { game } : {}) } })
}

export function toggleLike(postId) {
  return call(`/posts/${encodeURIComponent(postId)}/like`, { method: 'POST', body: { id: readIdentity().id } })
}

export function fetchComments(postId) {
  return call(`/posts/${encodeURIComponent(postId)}/comments`).then((payload) => payload?.comments || [])
}

export function publishComment(postId, text) {
  return call(`/posts/${encodeURIComponent(postId)}/comments`, { method: 'POST', body: { author: authorOf(), text } })
}

export function deletePost(postId) {
  return call(`/posts/${encodeURIComponent(postId)}`, { method: 'DELETE', body: { id: readIdentity().id } })
}

/** `刚刚`, `12 分钟前`, `昨天 21:04`, then a date. */
export function relativeTime(iso) {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const now = new Date()
  const minutes = Math.floor((now - at) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24 && now.getDate() === at.getDate()) return `${hours} 小时前`
  const two = (value) => String(value).padStart(2, '0')
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (at >= yesterday && at < now) return `昨天 ${clock}`
  if (at.getFullYear() === now.getFullYear()) return `${at.getMonth() + 1} 月 ${at.getDate()} 日`
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
}