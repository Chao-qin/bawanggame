// Release bodies come from GitHub Markdown. The popup shows readable text, not raw '##', '*', '**' or tracker URLs.
export function cleanReleaseText(input) {
  const lines = String(input ?? '').split(/\r?\n/)
  const out = []
  for (const raw of lines) {
    let line = raw.trim()
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('')
      continue
    }
    line = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*+]\s+/, '• ')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/https?:\/\/\S+/g, (url) => {
        const pull = url.match(/\/pull\/(\d+)/)
        if (pull) return `#${pull[1]}`
        const compare = url.match(/\/compare\/([^\s]+)/)
        if (compare) return compare[1].replace(/\.\.\./g, ' → ')
        return ''
      })
      .replace(/\s{2,}/g, ' ')
      .trim()
    // A heading whose only content was a removed link adds nothing.
    if (!line || line === 'Full Changelog:' || line === 'Full Changelog') {
      if (!line) continue
    }
    out.push(line)
  }
  return out.join('\n').replace(/\n{2,}/g, '\n\n').trim()
}