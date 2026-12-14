// Adding one game to the Android home screen from inside the app. The icon is drawn here (the game's own icon, with
// the app's mark as a badge in the bottom-right corner) and handed to the native shortcut module as PNG; the native
// side only composes a fallback when the page could not draw one.
import { isEmbeddedHost } from './online.js'

const SHORTCUT_ICON = '/icon-192.png'
const ICON_SIZE = 256
const REQUEST_MS = 20_000

const COLORS = ['#2fe0c2', '#54a0ff', '#ff9f43', '#ee5253', '#5f27cd', '#10ac84', '#f368e0', '#576574']

function host() {
  const bridge = typeof window === 'undefined' ? null : window.__XIAOCHAO_RN_HOST__
  const capabilities = Array.isArray(bridge?.capabilities) ? bridge.capabilities : []
  return isEmbeddedHost() && capabilities.includes('shortcut.create') && typeof bridge?.request === 'function' ? bridge : null
}

export function canCreateGameShortcut() {
  return Boolean(host())
}

function colorForName(name) {
  let hash = 0
  for (const char of String(name || 'game')) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return COLORS[hash % COLORS.length]
}

function shortcutId(route) {
  let hash = 2166136261
  for (const char of String(route || '')) {
    hash ^= char.codePointAt(0)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return 'game-' + hash.toString(36)
}

function loadImage(url, crossOrigin = true) {
  return new Promise((resolve) => {
    if (!url) { resolve(null); return }
    const image = new Image()
    if (crossOrigin) image.crossOrigin = 'anonymous'
    const timer = setTimeout(() => { image.src = ''; resolve(null) }, 5000)
    image.onload = () => { clearTimeout(timer); resolve(image) }
    image.onerror = () => { clearTimeout(timer); resolve(null) }
    image.src = url
  })
}

function absoluteIconUrl(value) {
  if (!value) return ''
  try {
    const url = new URL(String(value), window.location.href)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : ''
  } catch (_) {
    return ''
  }
}

function coverDraw(context, image, box) {
  const scale = Math.max(box.width / image.width, box.height / image.height)
  const width = image.width * scale
  const height = image.height * scale
  context.save()
  context.beginPath()
  context.rect(box.x, box.y, box.width, box.height)
  context.clip()
  context.drawImage(image, box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height)
  context.restore()
}

/** The game icon with the app badge, as PNG base64; `{ iconUrl }` lets the native side try when the canvas is tainted. */
export async function composeShortcutIcon(game) {
  const remoteIcon = absoluteIconUrl(game?.iconUrl)
  if (typeof document === 'undefined') return { iconUrl: remoteIcon }
  const canvas = document.createElement('canvas')
  canvas.width = ICON_SIZE
  canvas.height = ICON_SIZE
  const context = canvas.getContext('2d')
  if (!context) return { iconUrl: remoteIcon }
  const fallbackColor = colorForName(game?.name)
  context.fillStyle = fallbackColor
  context.fillRect(0, 0, ICON_SIZE, ICON_SIZE)

  const [art, badge] = await Promise.all([
    loadImage(remoteIcon || game?.iconUrl),
    loadImage(SHORTCUT_ICON, false),
  ])
  if (art) {
    coverDraw(context, art, { x: 8, y: 8, width: ICON_SIZE - 16, height: ICON_SIZE - 16 })
  } else {
    // A remote cover that the browser cannot read is drawn by Android instead; only a truly missing cover falls back
    // to the initial here.
    if (remoteIcon) return { iconUrl: remoteIcon }
    const initial = [...String(game?.name || '游')][0] || '游'
    context.fillStyle = 'rgba(255,255,255,0.94)'
    context.font = '700 132px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(initial, ICON_SIZE / 2, ICON_SIZE / 2 - 8)
  }
  // The badge asset is same-origin; if it failed, let Android compose the badge around the cover.
  if (!badge && remoteIcon) return { iconUrl: remoteIcon }
  // A soft pink-white badge ring keeps the app mark legible on any game artwork.
  const radius = 43
  const cx = ICON_SIZE - 49
  const cy = ICON_SIZE - 49
  context.save()
  context.beginPath()
  context.arc(cx, cy, radius, 0, Math.PI * 2)
  context.fillStyle = '#fffcf5'
  context.fill()
  context.restore()
  if (badge) {
    const size = radius * 2 - 12
    context.save()
    context.beginPath()
    context.arc(cx, cy, size / 2, 0, Math.PI * 2)
    context.clip()
    context.drawImage(badge, cx - size / 2, cy - size / 2, size, size)
    context.restore()
  }
  try {
    const dataUrl = canvas.toDataURL('image/png')
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), iconUrl: remoteIcon }
  } catch (_) {
    // A remote icon without CORS taints the canvas. The native side downloads the address itself and adds the badge.
    return { iconUrl: game?.iconUrl || '' }
  }
}

/** Creates (or offers to pin) a home-screen icon that opens this game directly. */
export async function createGameShortcut(game, route) {
  const bridge = host()
  if (!bridge) throw new Error('请在 App 内添加桌面图标')
  const name = String(game?.name || game?.file || '小潮霸王')
  const icon = await composeShortcutIcon(game)
  const result = await bridge.request('shortcut.create', {
    id: shortcutId(route),
    name,
    route: '/' + String(route || '').replace(/^#?\/?/, ''),
    iconBase64: icon.base64 || '',
    iconUrl: icon.iconUrl || '',
    fallbackColor: colorForName(name),
  }, REQUEST_MS)
  if (!result?.ok) throw new Error(result?.error || '系统没有创建桌面图标')
  return result
}
