// Device account client: a username and password are exchanged for a bearer token kept in this browser.
import { serviceOrigin } from './service-origin.js'

export const ACCOUNT_KEY = 'xiaochao.account.v1'
export const ACCOUNT_CHANGE_EVENT = 'xiaochao:account-change'
const BASE = '/api/account'
let revision = 0

function accountChanged() {
  revision += 1
  globalThis.window?.dispatchEvent(new Event(ACCOUNT_CHANGE_EVENT))
}

export class AccountError extends Error {
  constructor(message, status = 0, code = '') {
    super(message)
    this.name = 'AccountError'
    this.status = status
    this.code = code
  }
}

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
  accountChanged()
}

export function clearAccount(storage = globalThis.localStorage) {
  try { storage?.removeItem(ACCOUNT_KEY) } catch {}
  accountChanged()
}

const MESSAGES = {
  username_taken: '这个用户名已经有人用了',
  bad_credentials: '用户名或密码不对',
  too_many_attempts: '尝试次数太多，过几分钟再试',
  too_many_accounts: '注册太频繁，稍后再试',
  already_registered: '这个账号已经设置过用户名',
}

async function call(path, { method = 'GET', body, token } = {}) {
  let response
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    response = await fetch(serviceOrigin() + BASE + path, {
      method, headers, credentials: 'omit', ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch {
    throw new AccountError('网络不可用，请稍后再试')
  }
  let payload = null
  try { payload = await response.json() } catch {}
  if (!response.ok) {
    const code = payload?.error || ''
    throw new AccountError(MESSAGES[code] || (response.status === 401 ? '登录状态已失效，请重新登录' : '账号服务暂时不可用'), response.status, code)
  }
  return payload
}

/** Creates an account and keeps its session; the profile stays local as well, so the app works offline. */
export async function registerAccount({ username, password, name, avatar }) {
  const payload = await call('/register', { method: 'POST', body: { username, password, name, avatar } })
  write({ token: payload.token, user: payload.user })
  return payload.user
}

export async function loginAccount({ username, password }) {
  const payload = await call('/login', { method: 'POST', body: { username, password } })
  write({ token: payload.token, user: payload.user })
  return payload.user
}

/** Ends this device's session. The local copy is cleared even if the request fails. */
export async function logoutAccount() {
  const account = read()
  clearAccount()
  if (!account) return
  try { await call('/logout', { method: 'POST', token: account.token }) } catch {}
}

/** Turns an older device account into an account with credentials, keeping the current session. */
export async function claimAccount({ username, password }) {
  const account = read()
  if (!account) throw new AccountError('还没有可升级的账号')
  const payload = await call('/claim', { method: 'POST', body: { username, password }, token: account.token })
  write({ token: account.token, user: payload.user })
  return payload.user
}

export async function updateAccount({ name, avatar }) {
  const account = read()
  if (!account) throw new AccountError('还没有登录')
  const payload = await call('/me', { method: 'PATCH', body: { name, avatar }, token: account.token })
  write({ token: account.token, user: payload.user })
  return payload.user
}

/** Confirms the stored session still works; a rejected token is dropped instead of being trusted. */
export async function refreshAccount() {
  const account = read()
  if (!account) return null
  const started = revision
  try {
    const payload = await call('/me', { token: account.token })
    if (revision !== started) return null
    write({ token: account.token, user: payload.user })
    return payload.user
  } catch (error) {
    if (revision !== started) return null
    if (error?.status === 401) { clearAccount(); return null }
    return account.user
  }
}