// Cloud backups use a high-entropy sync code instead of an email/password account. The code is the only key: the
// server stores its hash, and the browser keeps it in localStorage. Losing the code loses access to the cloud copies.
export const SYNC_CODE_KEY = 'xiaochao.sync.code.v1'
export const CLOUD_MAX_BYTES = 16 * 1024 * 1024
/** The packaged app is served by its own static host, which has no `/__sync` route; cloud backup is web-only. */
export function cloudBackupAvailable(location = globalThis.location) {
  try { return new URLSearchParams(location?.search || '').get('host') !== 'rn' } catch { return true }
}
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE = /^[0-9A-HJKMNP-TV-Z]{24}$/

export class CloudBackupError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message)
    this.name = 'CloudBackupError'
    this.status = status
    this.code = code
  }
}

export function normalizeSyncCode(value) {
  const compact = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1')
  return CODE.test(compact) ? compact : ''
}

export function formatSyncCode(value) {
  const code = normalizeSyncCode(value)
  return code ? code.match(/.{4}/g).join('-') : ''
}

export function readStoredSyncCode(storage = globalThis.localStorage) {
  try { return normalizeSyncCode(storage?.getItem(SYNC_CODE_KEY)) } catch { return '' }
}

export function storeSyncCode(code, storage = globalThis.localStorage) {
  const normalized = normalizeSyncCode(code)
  if (!normalized) throw new Error('同步码格式不正确')
  try { storage?.setItem(SYNC_CODE_KEY, normalized) } catch {}
  return normalized
}

export function forgetStoredSyncCode(storage = globalThis.localStorage) {
  try { storage?.removeItem(SYNC_CODE_KEY) } catch {}
}

function errorText(status, code, serverMessage = '') {
  if (code === 'account_full') return serverMessage || '云备份空间不足，请先删除旧备份'
  if (code === 'storage_full') return serverMessage || '云备份服务器空间不足，请稍后再试'
  if (status === 401) return '同步码不存在或已失效'
  if (status === 404) return '云备份不存在或已过期'
  if (status === 413 || code === 'package_too_large') return serverMessage || '备份包超过大小上限，无法上传'
  if (status === 429) return '操作太频繁，请稍后再试'
  return code === 'rate_limited' ? '操作太频繁，请稍后再试' : '云端备份操作失败'
}

async function request(path, { code = '', method = 'GET', body, fetchImpl = (...args) => fetch(...args) } = {}) {
  // A stalled upload must not leave every cloud button disabled forever: 45 s is longer than a 16 MB upload needs.
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 60_000) : null
  let response
  let data = null
  try {
    response = await fetchImpl(path, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(code ? { authorization: `Bearer ${code}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(controller ? { signal: controller.signal } : {}),
    })
    // The body is part of the request: a download that stalls after its headers must still time out.
    try { data = await response.json() } catch {}
  } catch (error) {
    if (error?.name === 'AbortError') throw new CloudBackupError('云端备份超时，请稍后再试', { code: 'timeout' })
    throw new CloudBackupError('网络不可用，云端备份没有完成', { code: 'offline' })
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (!response.ok) {
    throw new CloudBackupError(errorText(response.status, data?.error, data?.message), { status: response.status, code: data?.error || '' })
  }
  return data
}

export async function createCloudAccount(fetchImpl) {
  const data = await request('/__sync', { method: 'POST', fetchImpl })
  if (!data || !normalizeSyncCode(data.code)) throw new CloudBackupError('云端返回的同步码不可用', { code: 'invalid_response' })
  return { code: normalizeSyncCode(data.code), formatted: data.formatted || formatSyncCode(data.code) }
}

export async function listCloudBackups(code, fetchImpl) {
  const normalized = normalizeSyncCode(code)
  if (!normalized) throw new CloudBackupError('同步码格式不正确', { code: 'invalid_code' })
  const data = await request('/__sync', { code: normalized, fetchImpl })
  return Array.isArray(data?.backups) ? data.backups : []
}

export async function uploadCloudBackup(code, pkg, { name, fetchImpl } = {}) {
  const normalized = normalizeSyncCode(code)
  if (!normalized) throw new CloudBackupError('同步码格式不正确', { code: 'invalid_code' })
  const text = JSON.stringify(pkg)
  if (new TextEncoder().encode(text).byteLength > CLOUD_MAX_BYTES) {
    throw new CloudBackupError('备份包超过 16 MB，无法上传', { status: 413, code: 'package_too_large' })
  }
  const label = String(name || `云备份 ${new Date().toLocaleString('zh-CN', { hour12: false })}`).slice(0, 80)
  const data = await request('/__sync/backups', {
    code: normalized,
    method: 'POST',
    body: { name: label, slots: Array.isArray(pkg?.slots) ? pkg.slots.length : 0, package: pkg },
    fetchImpl,
  })
  return data.backup
}

export async function downloadCloudBackup(code, id, fetchImpl) {
  const normalized = normalizeSyncCode(code)
  if (!normalized) throw new CloudBackupError('同步码格式不正确', { code: 'invalid_code' })
  return request(`/__sync/backups/${encodeURIComponent(id)}`, { code: normalized, fetchImpl })
}

export async function deleteCloudBackup(code, id, fetchImpl) {
  const normalized = normalizeSyncCode(code)
  if (!normalized) throw new CloudBackupError('同步码格式不正确', { code: 'invalid_code' })
  return request(`/__sync/backups/${encodeURIComponent(id)}`, { code: normalized, method: 'DELETE', fetchImpl })
}

export async function deleteCloudAccount(code, fetchImpl) {
  const normalized = normalizeSyncCode(code)
  if (!normalized) throw new CloudBackupError('同步码格式不正确', { code: 'invalid_code' })
  return request('/__sync', { code: normalized, method: 'DELETE', fetchImpl })
}

export { ALPHABET as SYNC_ALPHABET }