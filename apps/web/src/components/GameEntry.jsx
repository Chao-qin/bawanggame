import { Button, Card } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { mrpBadges } from '../maopao.js'
import { onlineFetch } from '../online.js'

function initialFor(value) {
  return (value || '?').trim().charAt(0).toUpperCase()
}

const libraryArtworkClass = (game) => game.kind === 'maopao' ? 'cardIcon artworkFill' : 'cardIcon'

/** Where a library's game is kept. */
export const placeLabel = (game) => (game.local ? '本机已安装' : game.kind === 'j2me' ? '服务器提供' : game.kind === 'flash' ? '内置' : '')

export function GameArtwork({ src, name, className = '' }) {
  const [failed, setFailed] = useState(null)
  return <span className={`gameArtwork ${className}`} aria-hidden="true">
    {src && src !== failed
      ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />
      : initialFor(name)}
  </span>
}

/** Show the first screenshot only once the original image has actually decoded. */
function StoreScreenshot({ lookup, name }) {
  const ref = useRef(null)
  useEffect(() => {
    const slot = ref.current
    const controller = new AbortController()
    let image
    let timer
    const cancel = () => {
      controller.abort()
      if (image && !image.isConnected) image.removeAttribute('src')
    }
    async function load() {
      timer = setTimeout(cancel, 10_000)
      try {
        const response = await onlineFetch(lookup, controller.signal)
        if (!response.ok) return
        const { iconUrl } = await response.json()
        if (controller.signal.aborted || !iconUrl) return
        const url = new URL(iconUrl)
        if (url.protocol !== 'https:') return
        // A detached image keeps expected upstream failures out of the document's resource error reporting.
        image = new Image()
        image.alt = ''
        image.referrerPolicy = 'no-referrer'
        image.src = url.href
        await image.decode()
        if (!controller.signal.aborted) slot.append(image)
      } catch { /* No decodable screenshot: keep the initial. */ }
      finally { clearTimeout(timer) }
    }
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || controller.signal.aborted) return
      observer.disconnect()
      void load()
    }) : null
    if (observer) observer.observe(slot)
    else void load()
    return () => {
      observer?.disconnect()
      clearTimeout(timer)
      cancel()
      image?.remove()
    }
  }, [lookup])
  return <span className="gameArtwork flashCover" aria-hidden="true">
    <span ref={ref} className="storeScreenshot" />
    <span className="storeScreenshotFallback">{initialFor(name)}</span>
  </span>
}

export function LibraryGameEntry({ game, onOpen, selected, selecting, disabled }) {
  return <button
    type="button"
    className={'card' + (selected ? ' cardSelected' : '')}
    aria-pressed={selecting && game.local ? selected : undefined}
    aria-disabled={disabled || undefined}
    disabled={disabled}
    onClick={() => onOpen(game)}
    title={game.name}
  >
    {selected && <span className="cardCheck" aria-hidden="true">✓</span>}
    <GameArtwork src={game.iconUrl} name={game.name} className={libraryArtworkClass(game)} />
    <span className="gameEntryInfo">
      <span className="cardName">{game.name}</span>
      <span className="cardMeta">{[game.vendor, formatSize(game.size), placeLabel(game), ...(game.kind === 'maopao' ? mrpBadges(game) : [])].filter(Boolean).join(' · ') || '\u00a0'}</span>
    </span>
  </button>
}

export function RecentGameEntry({ game, onOpen }) {
  const plays = game.plays != null ? game.plays + ' 次游玩' : ''
  return <button type="button" className="miniCard" onClick={() => onOpen(game)} title={game.name}>
    <GameArtwork src={game.iconUrl} name={game.name} className={libraryArtworkClass(game)} />
    <span className="gameEntryInfo">
      <span className="cardName">{game.name}</span>
      {plays && <span className="cardMeta">{plays}</span>}
    </span>
  </button>
}

export function StoreGameEntry({ title, metadata, action, cover }) {
  return <Card className="storeCard" bodyClassName="storeCardBody">
    {cover.lookup && !cover.src
      ? <StoreScreenshot key={cover.lookup} lookup={cover.lookup} name={cover.fallback} />
      : <GameArtwork className="flashCover" src={cover.src} name={cover.fallback} />}
    <div className="storeInfo">
      <h3 className="storeInfoTitle">{title}</h3>
      <p className="storeInfoMeta">{metadata}</p>
    </div>
    <Button className="downloadButton" color="primary" size="small" type="button" onClick={action.onClick} disabled={action.disabled}>
      {action.label}
    </Button>
  </Card>
}

function formatSize(size) {
  if (!size) return ''
  if (size >= 1024 * 1024) return (size / 1024 / 1024).toFixed(1) + ' MB'
  return Math.max(1, Math.round(size / 1024)) + ' KB'
}
