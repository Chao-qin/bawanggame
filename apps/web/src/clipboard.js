/** Copies text through the Clipboard API, or a temporary selection when the page is not allowed to use it. */
export async function copyText(text) {
  const value = String(text || '')
  if (!value) throw new Error('没有可复制的内容')
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch (_) {}
  }
  const area = document.createElement('textarea')
  area.value = value
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  area.setSelectionRange(0, value.length)
  let copied = false
  try { copied = document.execCommand('copy') } finally { area.remove() }
  if (!copied) throw new Error('复制失败，请手动选择链接')
  return true
}

/** Whether the browser can put a promise on the clipboard, keeping one tap's activation while that promise resolves. */
export function canCopyDeferred() {
  return typeof navigator !== 'undefined'
    && typeof navigator.clipboard?.write === 'function'
    && typeof globalThis.ClipboardItem === 'function'
}

/**
 * The single clipboard write of a tap, whose text may still be loading. Returns the text that was written, or null
 * when this browser cannot write deferred content (the caller then copies its fallback synchronously).
 */
export async function copyTextDeferred(text, fallback) {
  if (!canCopyDeferred()) return null
  const value = Promise.resolve(text).then((resolved) => String(resolved || fallback || ''))
  await navigator.clipboard.write([new globalThis.ClipboardItem({ 'text/plain': value })])
  return await value
}
