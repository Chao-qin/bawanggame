import { useEffect, useMemo, useState } from 'react'
import { validArtwork } from '../artwork.js'
import { fetchServerGames } from '../games.js'
import { hasLocalJars } from '../lobby-data.js'
import { list as listLocalFlash } from '../localFlash.js'
import { shownText } from '../names.js'
import { FLASH_GAMES } from '../flash-games.js'
import { resolveGameForSave } from '../continue-playing.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { Text } from './Text.js'
import '../bplus.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: 'HTML5', libretro: '经典主机', 'local-revival': 'MRP' }
const TONES = ['teal', 'coral', 'violet', 'lime', 'rose', 'amber']
const toneOf = (game) => {
  let hash = 0
  for (const char of String(game?.name || game?.file || '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return TONES[hash % TONES.length]
}
const initialOf = (game) => Array.from(String(game?.name || '游'))[0] || '游'

// The catalogue is loaded once per app launch: home, discover and search all read the same list instead of firing
// four catalogue requests on every visit. Locally imported games join it, so 继续游戏 can resolve their saves.
let catalogue = FLASH_GAMES.slice()
let catalogueStarted = false
const catalogueListeners = new Set()
const catalogueKeys = new Set(FLASH_GAMES.map((game) => `${game.kind}:${game.file}`))

function mergeGames(games) {
  let changed = false
  for (const game of games || []) {
    const key = `${game.kind}:${game.file}`
    if (!game?.file || catalogueKeys.has(key)) continue
    catalogueKeys.add(key)
    catalogue.push(game)
    changed = true
  }
  if (changed) for (const notify of catalogueListeners) notify()
}

let localCatalogue = []

async function mergeLocalGames() {
  // Reuse the existing object (and its cover URL) when a record is still installed; drop records that left the device.
  const known = new Map(localCatalogue.map((game) => [`${game.kind}:${game.file}`, game]))
  const next = []
  const add = (game) => {
    const old = known.get(`${game.kind}:${game.file}`)
    next.push(old ? Object.assign(old, game) : game)
  }
  try {
    if (hasLocalJars()) {
      for (const info of await window.LocalJars.list()) {
        if (!info?.file) continue
        const old = known.get(`j2me:${info.file}`)
        add({
          kind: 'j2me', file: info.file, name: info.name || info.file, vendor: shownText(info.vendor),
          size: info.data ? info.data.size : 0,
          iconUrl: old?.iconUrl || (info.icon ? URL.createObjectURL(info.icon) : null), local: true,
        })
      }
    }
  } catch {}
  try {
    const { records } = await listLocalFlash()
    for (const record of records || []) {
      const old = known.get(`flash:${record.id}`)
      add({
        kind: 'flash', file: record.id, name: record.name, vendor: '', desc: record.description || '', size: record.size,
        iconUrl: old?.iconUrl || (validArtwork(record.artwork) ? URL.createObjectURL(record.artwork) : null), local: true,
      })
    }
  } catch {}
  const nextKeys = new Set(next.map((game) => `${game.kind}:${game.file}`))
  const removed = localCatalogue.filter((game) => !nextKeys.has(`${game.kind}:${game.file}`))
  if (removed.length) {
    const gone = new Set(removed.map((game) => `${game.kind}:${game.file}`))
    catalogue = catalogue.filter((game) => !gone.has(`${game.kind}:${game.file}`))
    for (const key of gone) catalogueKeys.delete(key)
  }
  localCatalogue = next
  mergeGames(next)
  if (removed.length) for (const notify of catalogueListeners) notify()
}

function startCatalogue() {
  if (catalogueStarted) return
  catalogueStarted = true
  for (const kind of ['j2me', 'maopao', 'html5', 'libretro']) {
    fetchServerGames(kind).then((list) => mergeGames(list)).catch(() => {})
  }
  void mergeLocalGames()
  globalThis.window?.addEventListener?.('xiaochao:local-change', () => { void mergeLocalGames() })
}

export function useBPlusGames() {
  // Bundled Flash games render immediately; a slow remote catalogue is merged in as it arrives.
  const [games, setGames] = useState(() => catalogue)
  useEffect(() => {
    const notify = () => setGames(catalogue.slice())
    catalogueListeners.add(notify)
    startCatalogue()
    return () => { catalogueListeners.delete(notify) }
  }, [])
  return games
}

export function BPlusCover({ game, index = 0, onPlay }) {
  return <button type="button" className={`bplusCover tone-${toneOf(game)}`} onClick={() => onPlay?.(game)} title={game.name}>
    <span className="bplusCoverArt" aria-hidden="true">
      {game.iconUrl ? <img src={game.iconUrl} alt="" loading="lazy" /> : <b>{initialOf(game)}</b>}
    </span>
    <span className="bplusCoverName">{game.name}</span>
    <span className="bplusCoverMeta">{PLATFORM_LABEL[game.kind] || game.kind}</span>
  </button>
}

/** B+ home: continue hero, daily pick, recommended cover shelf and the newest saves. */
export function BPlusHome({ onPlay, onOpenSaves, onOpenLibrary }) {
  const games = useBPlusGames()
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list || []) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [])

  const hero = useMemo(() => {
    for (const row of rows || []) {
      // Java/冒泡 apply a pending or automatic slot on launch; a newer manual slot is not what will resume.
      if ((row.platform === 'j2me' || row.platform === 'mrp') && row.kind !== 'auto') continue
      const game = resolveGameForSave(row, games || [])
      if (game) return { row, game }
    }
    const game = games?.[0]
    return game ? { row: null, game } : null
  }, [games, rows])

  const recommended = useMemo(() => (games || []).filter((game) => game !== hero?.game).slice(0, 8), [games, hero])
  const daily = games?.length ? games[new Date().getDate() % games.length] : null
  const recents = (rows || []).slice(0, 3).map((row) => ({ row, game: resolveGameForSave(row, games || []) }))

  return <div className="bplusHome">
    <div className="bplusPageHead">
      <div>
        <Text size="label" tone="accent">小潮霸王</Text>
        <Text as="h1" size="display">今天玩点什么？</Text>
      </div>
      <button type="button" className="bplusRoundAction" onClick={onOpenLibrary} aria-label="打开游戏库">＋</button>
    </div>

    {rows === null ? <div className="bplusHero bplusHeroLoading" aria-label="正在读取存档" /> : hero ? <button type="button" className="bplusHero" onClick={() => onPlay?.(hero.game)}>
      <span className="bplusHeroChip">{hero.row ? '继续游戏' : '开始游戏'}</span>
      <span className="bplusHeroPlatform">{PLATFORM_LABEL[hero.game.kind] || hero.game.kind}</span>
      <span className="bplusHeroMeta">{hero.row ? `${flashSaveStamp(hero.row.at)} · ${hero.row.slot}` : '从游戏库挑一款经典'}</span>
      <strong className="bplusHeroTitle">{hero.game.name}</strong>
      <span className="bplusHeroSub">{hero.row ? (hero.row.platform === 'maopao' ? '自动备份已开启' : '存档保存在本机') : '即点即玩，无需安装'}</span>
      <span className="bplusPlay" aria-hidden="true">▶</span>
      <span className="bplusHeroProgress" aria-hidden="true" />
    </button> : <div className="bplusHero bplusHeroEmpty"><strong className="bplusHeroTitle">还没有游戏</strong><span className="bplusHeroSub">去游戏库添加第一款游戏</span></div>}

    {daily && <button type="button" className="bplusDaily" onClick={() => onPlay?.(daily)}>
      <span className="bplusDailyIcon" aria-hidden="true">日</span>
      <span><b>今日一局 · {daily.name}</b><small>{PLATFORM_LABEL[daily.kind] || daily.kind} · 玩一局再走</small></span>
      <span aria-hidden="true">›</span>
    </button>}

    <section className="bplusSection">
      <header><h2>为你推荐</h2><button type="button" onClick={onOpenLibrary}>全部 ›</button></header>
      {games === null ? <div className="bplusSkeletonRow" aria-label="正在加载推荐" /> : recommended.length
        ? <div className="bplusShelf">{recommended.map((game, index) => <BPlusCover key={`${game.kind}:${game.file}`} game={game} index={index} onPlay={onPlay} />)}</div>
        : <Text size="meta" tone="muted">游戏库现在还是空的。</Text>}
    </section>

    <section className="bplusSection">
      <header><h2>最近游玩</h2><button type="button" onClick={onOpenSaves}>存档中心 ›</button></header>
      {recents.length ? <div className="bplusRecent">{recents.map(({ row, game }) => <button key={`${row.platform}:${row.id}`} type="button" className="bplusRecentRow" onClick={() => game ? onPlay?.(game) : onOpenSaves?.()}>
        <span className={`bplusRecentArt tone-${game ? toneOf(game) : 'teal'}`} aria-hidden="true">{game ? initialOf(game) : '存'}</span>
        <span className="bplusRecentText"><b>{game?.name || row.gameName || row.gameKey}</b><small>{PLATFORM_LABEL[row.platform] || row.platform} · {flashSaveStamp(row.at)}</small></span>
        <span className="bplusRecentPlay" aria-hidden="true">▶</span>
      </button>)}</div> : <Text size="meta" tone="muted">玩过的游戏会出现在这里。</Text>}
    </section>
  </div>
}

/** B+ discover: one weekly pick and a shelf per platform. */
export function BPlusDiscover({ onPlay, onOpenLibrary, onOpenPlatform }) {
  const games = useBPlusGames()
  const groups = useMemo(() => {
    const map = new Map()
    for (const game of games || []) {
      if (!map.has(game.kind)) map.set(game.kind, [])
      map.get(game.kind).push(game)
    }
    return [...map.entries()].filter(([, list]) => list.length)
  }, [games])
  const weekly = games?.[1] || games?.[0]
  return <div className="bplusHome bplusDiscover">
    <div className="bplusPageHead"><div><Text size="label" tone="accent">发现</Text><Text as="h1" size="display">老游戏，新玩法</Text></div></div>
    {weekly && <button type="button" className={`bplusHero tone-${toneOf(weekly)}`} onClick={() => onPlay?.(weekly)}>
      <span className="bplusHeroChip">本周精选</span>
      <span className="bplusHeroPlatform">{PLATFORM_LABEL[weekly.kind] || weekly.kind}</span>
      <strong className="bplusHeroTitle">{weekly.name}</strong>
      <span className="bplusHeroSub">{weekly.desc || '和朋友一起，再来一局。'}</span>
      <span className="bplusPlay" aria-hidden="true">▶</span>
    </button>}
    {games === null ? <div className="bplusSkeletonRow" /> : <section className="bplusSection">
      <header><h2>按平台浏览</h2><button type="button" onClick={onOpenLibrary}>全部 ›</button></header>
      <div className="bplusPlatformTiles">
        {groups.map(([kind, list], index) => <button key={kind} type="button" className={`bplusPlatformTile tone-${TONES[index % TONES.length]}`} onClick={() => onOpenPlatform?.(kind)}>
          <span>{PLATFORM_LABEL[kind] || kind}</span>
          <small>{list.length} 款</small>
        </button>)}
      </div>
    </section>}
    {games === null ? <div className="bplusSkeletonRow" /> : <section className="bplusSection">
      <header><h2>新上架</h2><button type="button" onClick={onOpenLibrary}>游戏库 ›</button></header>
      <div className="bplusNewGrid">{(games || []).slice(0, 9).map((game, index) => <BPlusCover key={`${game.kind}:${game.file}`} game={game} index={index} onPlay={onPlay} />)}</div>
    </section>}
  </div>
}