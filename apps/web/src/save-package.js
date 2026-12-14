// V2 save package: one portable file for save slots from every runtime. A package can hold several slots, and a slot
// can hold several files (J2ME record stores + memory card, MRP virtual file system, Flash SharedObject entries).
// Existing runtime databases stay the source of truth; this module only serializes and validates user-visible copies.
export const SAVE_PACKAGE_FORMAT = 'xiaochao-save-package'
export const SAVE_PACKAGE_VERSION = 2
export const SAVE_PACKAGE_MAX_BYTES = 128 * 1024 * 1024
export const LEGACY_J2ME_FORMAT = 'xiaochao-j2me-saves'
export const SAVE_PLATFORMS = ['j2me', 'flash', 'mrp', 'html5', 'libretro']

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function fail(message) {
  throw new Error(message)
}

export function bytesToBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (let index = 0; index < view.length; index += 32768) {
    binary += String.fromCharCode(...view.subarray(index, index + 32768))
  }
  return btoa(binary)
}

export function base64ToBytes(text) {
  const binary = atob(String(text || ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function textToBase64(text) {
  return bytesToBase64(encoder.encode(String(text ?? '')))
}

export function base64ToText(text) {
  return decoder.decode(base64ToBytes(text))
}

function fnv1a(bytes) {
  let hash = 0x811c9dc5
  for (const byte of bytes) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `fnv1a:${hash.toString(16).padStart(8, '0')}`
}

async function sha256(bytes) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  const digest = await subtle.digest('SHA-256', bytes)
  return `sha256:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** A checksum over the file's raw bytes: SHA-256 when Web Crypto is available, fnv1a otherwise. */
export async function fileChecksum(bytes) {
  return (await sha256(bytes)) || fnv1a(bytes)
}

async function sameChecksum(bytes, expected) {
  const actual = await fileChecksum(bytes)
  if (actual === expected) return true
  // A package written without Web Crypto is still valid when the same fallback is what verifies it.
  return !String(expected || '').startsWith('sha256:') && fnv1a(bytes) === expected
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const cleanString = (value, max = 200) => String(value ?? '').trim().slice(0, max)
const finiteTime = (value) => (Number.isFinite(Number(value)) ? Number(value) : Date.now())

function normalizeFile(file, index) {
  if (!isObject(file)) fail(`第 ${index + 1} 个文件格式错误`)
  const path = cleanString(file.path, 500)
  if (!path) fail(`第 ${index + 1} 个文件缺少路径`)
  if (typeof file.data !== 'string') fail(`文件「${path}」缺少数据`)
  // data is always base64 in a package; encoding only tells the runtime how to write it back.
  const bytes = base64ToBytes(file.data)
  return {
    path,
    encoding: file.encoding === 'utf8' ? 'utf8' : 'binary',
    data: file.data,
    checksum: String(file.checksum || ''),
    bytes: bytes.length,
  }
}

export function normalizeSaveSlot(slot) {
  if (!isObject(slot)) fail('存档槽格式错误')
  const platform = cleanString(slot.platform, 20)
  if (!SAVE_PLATFORMS.includes(platform)) fail(`不支持的平台：${platform || '未知'}`)
  const gameKey = cleanString(slot.gameKey, 300)
  const gameName = cleanString(slot.gameName, 200) || gameKey
  const name = cleanString(slot.slot, 200) || '存档'
  if (!gameKey) fail('存档槽缺少游戏标识')
  const files = (Array.isArray(slot.files) ? slot.files : []).map(normalizeFile)
  if (!files.length) fail(`存档「${name}」没有文件`)
  return {
    platform,
    gameKey,
    gameName,
    slot: name,
    kind: slot.kind === 'auto' ? 'auto' : 'manual',
    at: finiteTime(slot.at),
    format: cleanString(slot.format, 80) || 'unknown',
    formatVersion: Number.isFinite(Number(slot.formatVersion)) ? Number(slot.formatVersion) : 1,
    files,
    bytes: files.reduce((total, file) => total + file.bytes, 0),
    capabilities: Array.isArray(slot.capabilities) ? slot.capabilities.map((item) => cleanString(item, 40)).filter(Boolean) : [],
  }
}

/** Builds a package and fills in each file's checksum. The returned object is JSON-serializable. */
export async function createSavePackage({ slots, profile, settings, app, at = Date.now() } = {}) {
  if (!Array.isArray(slots) || !slots.length) fail('存档包至少需要一个槽位')
  const normalized = slots.map(normalizeSaveSlot)
  const withChecksums = []
  for (const slot of normalized) {
    const files = []
    for (const file of slot.files) {
      files.push({
        path: file.path,
        encoding: file.encoding,
        data: file.data,
        checksum: await fileChecksum(base64ToBytes(file.data)),
        bytes: file.bytes,
      })
    }
    withChecksums.push({ ...slot, files })
  }
  return {
    format: SAVE_PACKAGE_FORMAT,
    formatVersion: SAVE_PACKAGE_VERSION,
    createdAt: finiteTime(at),
    app: cleanString(app, 80) || 'xiaochao',
    profile: isObject(profile) ? profile : {},
    settings: isObject(settings) ? settings : {},
    slots: withChecksums,
  }
}

export function serializeSavePackage(pkg) {
  return JSON.stringify(pkg)
}

async function verifySlot(slot, index) {
  const normalized = normalizeSaveSlot(slot)
  for (const file of normalized.files) {
    if (!file.checksum) fail(`存档「${normalized.slot}」的第 ${index + 1} 个文件缺少校验和`)
    if (!(await sameChecksum(base64ToBytes(file.data), file.checksum))) {
      fail(`存档「${normalized.slot}」的文件「${file.path}」校验失败`)
    }
  }
  return normalized
}

/** Parses a v2 package or a legacy single-slot J2ME export. Throws a user-facing message on corruption. */
export async function parseSavePackage(input, { maxBytes = SAVE_PACKAGE_MAX_BYTES } = {}) {
  const text = typeof input === 'string' ? input : JSON.stringify(input)
  if (text.length > maxBytes) fail('存档包过大')
  let value
  try {
    value = typeof input === 'string' ? JSON.parse(input) : input
  } catch {
    fail('不是小潮霸王的存档包')
  }
  if (!isObject(value)) fail('不是小潮霸王的存档包')

  if (value.format === LEGACY_J2ME_FORMAT) {
    if (!Array.isArray(value.files) || !value.files.length) fail('旧 Java 存档缺少文件')
    const legacy = {
      platform: 'j2me',
      gameKey: cleanString(value.game, 300),
      gameName: cleanString(value.game, 200),
      slot: cleanString(value.name, 200) || '导入存档',
      kind: 'manual',
      at: finiteTime(value.at),
      format: LEGACY_J2ME_FORMAT,
      formatVersion: Number(value.version) || 1,
      files: value.files.map((file) => ({ path: file.path, data: file.data, encoding: 'binary' })),
    }
    return createSavePackage({ slots: [legacy], at: legacy.at })
  }

  if (value.format !== SAVE_PACKAGE_FORMAT) fail('不是小潮霸王的存档包')
  if (!Number.isInteger(value.formatVersion) || value.formatVersion < 1) fail('存档包缺少版本')
  if (value.formatVersion > SAVE_PACKAGE_VERSION) fail('存档包版本过高，请更新应用')
  if (!Array.isArray(value.slots) || !value.slots.length) fail('存档包没有槽位')

  const slots = []
  for (const [index, slot] of value.slots.entries()) slots.push(await verifySlot(slot, index))
  return {
    format: SAVE_PACKAGE_FORMAT,
    formatVersion: value.formatVersion,
    createdAt: finiteTime(value.createdAt),
    app: cleanString(value.app, 80) || 'xiaochao',
    profile: isObject(value.profile) ? value.profile : {},
    settings: isObject(value.settings) ? value.settings : {},
    slots,
  }
}

export function savePackageFileName(at = Date.now()) {
  const date = new Date(at)
  const two = (value) => String(value).padStart(2, '0')
  return `xiaochao-saves-${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}.json`
}