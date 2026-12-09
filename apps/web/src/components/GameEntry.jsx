import { Button, Card } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { mrpBadges } from '../maopao.js'
import { onlineFetch } from '../online.js'

function initialFor(value) {
  return (value || '?').trim().charAt(0).toUpperCase()
}

/** Where a library's game is kept. */
export const placeLabel = (game) => (game.local ? '本机已安装' : game.kind === 'j2me' ? '服务器提供' : game.kind === 'flash' ? '内置' : '')

export function GameArtwork({ src, lookup, name, className = '' }) {
  const [failed, setFailed] = useState(null)
  const [result, setResult] = useState(null)
  const ref = useRef(null)
  useEffect(() => {
    if (src || !lookup) return
    const controller = new AbortController()
    async function load() {
      try {
        const response = await onlineFetch(lookup, controller.signal)
        if (!response.ok) return
        const { iconUrl } = await response.json()
        if (!controller.signal.aborted && typeof iconUrl === 'string') setResult({ lookup, iconUrl })
      } catch { /* A missing screenshot leaves the existing artwork placeholder. */ }
    }
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || controller.signal.aborted) return
      observer.disconnect()
      void load()
    }) : null
    if (observer) observer.observe(ref.current)
    else void load()
    return () => {
      observer?.disconnect()
      controller.abort()
    }
  }, [src, lookup])
  const image = src || (result?.lookup === lookup ? result?.iconUrl : null)
  return <span ref={ref} className={`gameArtwork ${className}`} aria-hidden="true">
    {image && image !== failed
      ? <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy={lookup ? 'no-referrer' : undefined} onError={() => setFailed(image)} />
      : initialFor(name)}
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
    <GameArtwork src={game.iconUrl} name={game.name} className="cardIcon" />
    <span className="gameEntryInfo">
      <span className="cardName">{game.name}</span>
      <span className="cardMeta">{[game.vendor, formatSize(game.size), placeLabel(game), ...(game.kind === 'maopao' ? mrpBadges(game) : [])].filter(Boolean).join(' · ') || '\u00a0'}</span>
    </span>
  </button>
}

export function RecentGameEntry({ game, onOpen }) {
  const plays = game.plays != null ? game.plays + ' 次游玩' : ''
  return <button type="button" className="miniCard" onClick={() => onOpen(game)} title={game.name}>
    <GameArtwork src={game.iconUrl} name={game.name} className="cardIcon" />
    <span className="gameEntryInfo">
      <span className="cardName">{game.name}</span>
      {plays && <span className="cardMeta">{plays}</span>}
    </span>
  </button>
}

export function StoreGameEntry({ title, metadata, action, cover }) {
  return <Card className="storeCard" bodyClassName="storeCardBody">
    <GameArtwork className="flashCover" src={cover.src} lookup={cover.lookup} name={cover.fallback} />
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
