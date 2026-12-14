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
