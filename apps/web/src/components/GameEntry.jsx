import { Button, Card } from 'antd-mobile'
import { AddOutline, CheckOutline, LinkOutline, PlayOutline } from 'antd-mobile-icons'
import { useEffect, useRef, useState } from 'react'
import { mrpBadges } from '../maopao.js'
import { onlineFetch } from '../online.js'

function initialFor(value) {
  return (Array.from((value || '').trim())[0] || '?').toUpperCase()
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
function StoreArtwork({ lookup, name, src }) {
  const [screenshot, setScreenshot] = useState('')
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (src || !lookup) return
    const slot = ref.current
    const controller = new AbortController()
    let image
    let timer
    const cancel = () => {
      controller.abort()
      if (image && !image.complete) image.removeAttribute('src')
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
        if (!controller.signal.aborted) setScreenshot(url.href)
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
    }
  }, [lookup, src])
  const hue = Array.from(name).reduce((hash, char) => (hash * 31 + char.codePointAt(0)) % 360, 0)
  const initial = initialFor(name)
  const url = !failed && (src || screenshot)
  return <span className="storeCover" ref={ref} aria-hidden="true" style={{ '--hue': hue }}>
    <span className="storeBackdrop">
      {url && loaded ? <img src={url} alt="" referrerPolicy="no-referrer" /> : initial}
    </span>
    <span className="gameArtwork flashCover">
      {(!url || !loaded) && initial}
      {url && <img src={url} alt="" draggable={false} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />}
    </span>
  </span>
}

export function LibraryGameEntry({ game, onOpen, selected, selecting, disabled, meta, className = '', ariaLabel }) {
  const metaText = meta ?? [game.vendor, formatSize(game.size), placeLabel(game), ...(game.kind === 'maopao' ? mrpBadges(game) : [])].filter(Boolean).join(' · ')
  return <button
    type="button"
    className={'card' + (selected ? ' cardSelected' : '') + (className ? ` ${className}` : '')}
    aria-label={ariaLabel}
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
      <span className="cardMeta">{metaText || '\u00a0'}</span>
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

/** A first-class masonry card for an action that is not a catalogue game (for example adding a direct URL). */
export function StoreActionCard({ title, metadata, onClick }) {
  return <button type="button" className="storeCard storeActionCard" onClick={onClick} aria-label={title}>
    <span className="storeCardBody">
      <span className="storeCover storeActionCover" aria-hidden="true" style={{ '--hue': 168 }}>
        <span className="storeBackdrop" aria-hidden="true">+</span>
        <span className="gameArtwork flashCover"><LinkOutline aria-hidden="true" /></span>
      </span>
      <span className="storeInfo">
        <span className="storeInfoTitle">{title}</span>
        <span className="storeInfoMeta">{metadata}</span>
      </span>
      <span className="storeActionAdd" aria-hidden="true"><AddOutline /></span>
    </span>
  </button>
}

export function StoreGameEntry({ title, metadata, action, cover, size }) {
  const { ready, downloading, play } = action
  const startable = Boolean(play && ready && action.onClick)
  return <Card className={`storeCard${startable ? ' isStartable' : ''}`} bodyClassName="storeCardBody">
    <StoreArtwork key={cover.src || cover.lookup || title} src={cover.src} lookup={cover.lookup} name={cover.fallback} />
    <div className="storeInfo">
      <h3 className="storeInfoTitle" title={title}>{title}</h3>
      <p className="storeInfoMeta">{downloading ? action.label : [metadata, formatSize(size)].filter(Boolean).join(' · ')}</p>
    </div>
    {startable
      ? <span className="downloadButton storeStartBadge" aria-hidden="true"><PlayOutline /></span>
      : <Button className="downloadButton" aria-label={action.label + ' · ' + title} title={action.label}
        fill="none" size="small" type="button" onClick={action.onClick} disabled={action.disabled}>
        <span className="uiVisuallyHidden">{action.label}</span>
        {play ? <PlayOutline aria-hidden="true" /> : ready ? <CheckOutline aria-hidden="true" /> : <AddOutline aria-hidden="true" />}
      </Button>}
    {startable && <button type="button" className="storeCardStartOverlay" aria-label={action.label + ' · ' + title}
      title={action.label} onClick={action.onClick}><span className="uiVisuallyHidden">{action.label}</span></button>}
  </Card>
}

function formatSize(size) {
  if (!size) return ''
  if (size >= 1024 * 1024) return (size / 1024 / 1024).toFixed(1) + ' MB'
  return Math.max(1, Math.round(size / 1024)) + ' KB'
}
