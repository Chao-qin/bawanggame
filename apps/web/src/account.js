// Device account client. Registration returns a bearer token kept in this browser; there is no password to remember.
export const ACCOUNT_KEY = 'xiaochao.account.v1'
const BASE = '/api/account'

function read(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(ACCOUNT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.token !== 'string' || !parsed.user?.id) return null
    return parsed
  } catch { return null }
}

export function readAccount(storage = globalThis.localStorage) {
  return read(storage)
}

function write(value, storage = globalThis.localStorage) {
  try { storage?.setItem(ACCOUNT_KEY, JSON.stringify(value)) } catch {}
}

export function clearAccount(storage = globalThis.localStorage) {
  try { storage?.removeItem(ACCOUNT_KEY) } catch {}
}

async function call(path, { method = 'GET', body, token } = {}) {
  let response
  try {
    response = await fetch(BASE + path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      ...(token ? { headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), Authorization: `Bearer ${token}` } } : {}),
    })
  } catch {
    throw new Error('网络不可用，已先保存在本机')
  }
  let payload = null
  try { payload = await response.json() } catch {}
  if (!response.ok) {
    if (response.status === 429) throw new Error('注册太频繁，稍后再试')
    if (response.status === 401) throw new Error('登录状态已失效，请重新创建账号')
    throw new Error('账号服务暂时不可用')
  }
  return payload
}

/** Creates the device account and keeps its token. The profile stays local as well, so the app works offline. */
export async function registerAccount({ name, avatar }) {
  const payload = await call('/register', { method: 'POST', body: { name, avatar } })
  write({ token: payload.token, user: payload.user })
  return payload.user
}

export async function updateAccount({ name, avatar }) {
  const account = read()
  if (!account) throw new Error('还没有创建账号')
  const payload = await call('/me', { method: 'PATCH', body: { name, avatar }, token: account.token })
  write({ token: account.token, user: payload.user })
  return payload.user
}

/** Confirms the stored token still works; returns null when the server has forgotten this device. */
export async function refreshAccount() {
  const account = read()
  if (!account) return null
  try {
    const payload = await call('/me', { token: account.token })
    write({ token: account.token, user: payload.user })
    return payload.user
  } catch {
    return account.user
  }
}