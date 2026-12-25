import { HomebrewStore } from './HomebrewStore.jsx'
import { CatalogStore } from './CatalogStore.jsx'
import { SYSTEMS, DIRECTORY_TABS, STORE_TABS, storeIndex, revealTab } from '../platform-tabs.js'
import { Toast } from 'antd-mobile'
import useEmblaCarousel from 'embla-carousel-react'
import { useRefresher } from '../refresher.js'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { validArtwork } from '../artwork.js'
import { fetchServerGames } from '../games.js'
import { onlineFetch } from '../online.js'
import { hasLocalJars } from '../lobby-data.js'
import { list as listLocalFlash } from '../localFlash.js'
import { gameFromRecord, list as listLocalRoms } from '../localRoms.js'
import { libretroSaveKey } from '../libretro.js'
import { shownText } from '../names.js'
import { FLASH_GAMES } from '../flash-games.js'
import { j2meStorageId, resolveGameForSave } from '../continue-playing.js'
import { prefersReducedMotion } from '../motion.js'
import { viewportMode } from '../responsive.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { DAILY_GOAL_MS, dateKey, dailyStreak, ensureDaily, gameDayKey, markDailyComplete, replaceDaily } from '../daily.js'
import { playtimeFor } from '../playtime.js'
import { buildDailyCard, saveShareCard } from '../share-card.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { Text } from './Text.js'
import { InstallGuideCard } from './InstallGuideCard.jsx'
import { WeeklyChallengeCard } from './WeeklyChallengeCard.jsx'
import { FlashStore, JavaStore } from './Stores.jsx'
import '../bplus.css'

const MemoFlashStore = memo(FlashStore)
const MemoJavaStore = memo(JavaStore)
const MemoHomebrewStore = memo(HomebrewStore)
const MemoHeroCarousel = memo(BPlusHeroCarousel)

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: 'HTML5', libretro: '卡带', 'local-revival': 'MRP' }
const SAVE_PLATFORM = { j2me: 'j2me', maopao: 'mrp', flash: 'flash', html5: 'html5', libretro: 'libretro' }
const saveIdentity = (game) => ({
  platform: SAVE_PLATFORM[game.kind] || game.kind,
  gameKey: game.kind === 'j2me' ? j2meStorageId(game.file) : game.kind === 'maopao' ? `mrp:${game.file}` : game.kind === 'flash' ? `flash:${game.file}` : game.kind === 'libretro' ? libretroSaveKey(game) : game.file,
})
const savedToday = (game, rows) => {
  const { platform, gameKey } = saveIdentity(game)
  const today = dateKey()
  return (rows || []).some((row) => row.platform === platform && row.gameKey === gameKey && dateKey(new Date(Number(row.at) || 0)) === today)
}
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
  try {
    const { records } = await listLocalRoms()
    for (const record of records || []) {
      const game = gameFromRecord(record)
      const old = known.get(`${game.kind}:${game.file}`)
      next.push(old ? Object.assign(old, game) : game)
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
  onlineFetch('/__flash/catalog?page=1').then(async (response) => {
    if (!response.ok) throw new Error(`Flash catalog HTTP ${response.status}`)
    const body = await response.json()
    mergeGames((body.games || []).filter((game) => game?.code && game?.name).map((game) => ({
      kind: 'flash', file: game.code, name: game.name, vendor: 'Flash 商城', desc: '经典 Flash 小游戏',
      size: Number(game.size) || 0, iconUrl: game.coverUrl || null, local: false, storeCode: game.code,
    })))
  }).catch(() => {})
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
  return <button type="button" data-ripple="off" className={`bplusCover tone-${toneOf(game)}`} onClick={() => onPlay?.(game)} title={game.name}>
    <span className="bplusCoverArt" aria-hidden="true">
      {game.iconUrl ? <img src={game.iconUrl} alt="" loading="lazy" draggable={false} /> : <b>{initialOf(game)}</b>}
    </span>
    <span className="bplusCoverName">{game.name}</span>
    <span className="bplusCoverMeta">{SYSTEMS[game.system] || PLATFORM_LABEL[game.kind] || game.kind}</span>
  </button>
}

/** A drawn chevron: the ‹ and › glyphs sit off-centre inside a circle because of their side bearings. */
function ChevronIcon({ direction = 'left', size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={direction === 'left' ? 'M15.5 5 8.5 12l7 7' : 'M8.5 5 15.5 12l-7 7'}
      fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

/**
 * The banner's cover. Square icons and transparent art are contained on a blurred copy of themselves; portrait posters
 * are cropped to fill the tile, so a poster's own title band never shows up as a white strip.
 */
function HeroArt({ game }) {
  return <span className="bplusHeroArt" aria-hidden="true">
    {game.iconUrl ? <img src={game.iconUrl} alt="" loading="lazy" /> : <b>{initialOf(game)}</b>}
  </span>
}

/** One banner: Embla owns touch/mouse dragging and snapping; the UI adds autoplay, dots and arrows. */
function BPlusHeroCarousel({ slides, onPlay, stats }) {
  const count = slides.length
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: count > 1, align: 'start', duration: 24 })
  const [index, setIndex] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const paused = hovered || focused || dragging
  useEffect(() => {
    if (!emblaApi) return undefined
    emblaApi.reInit({ loop: count > 1, align: 'start', duration: 24 })
    const sync = () => setIndex(emblaApi.selectedScrollSnap())
    emblaApi.on('select', sync)
    emblaApi.on('reInit', sync)
    const startDrag = () => setDragging(true)
    const stopDrag = () => setDragging(false)
    emblaApi.on('pointerDown', startDrag)
    emblaApi.on('pointerUp', stopDrag)
    sync()
    return () => {
      emblaApi.off('select', sync)
      emblaApi.off('reInit', sync)
      emblaApi.off('pointerDown', startDrag)
      emblaApi.off('pointerUp', stopDrag)
    }
  }, [emblaApi, count])
  useEffect(() => {
    if (!emblaApi || count < 2 || paused) return undefined
    if (prefersReducedMotion(globalThis) || globalThis.document?.documentElement?.dataset.motion === 'reduce') return undefined
    const timer = setTimeout(() => emblaApi.scrollNext(), 6000)
    return () => clearTimeout(timer)
  }, [emblaApi, count, paused, index])
  if (!count) return null
  const goTo = (dot) => emblaApi?.scrollTo(dot, prefersReducedMotion(globalThis) || document.documentElement.dataset.motion === 'reduce')
  return <section className="bplusCarousel" aria-roledescription="carousel" aria-label="精选推荐"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
    onPointerCancel={() => setDragging(false)}
    onKeyDown={(event) => {
      if (count < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
      event.preventDefault()
      const direction = event.key === 'ArrowLeft' ? -1 : 1
      goTo((index + direction + count) % count)
    }}>
    <div className="bplusCarouselViewport" ref={emblaRef}>
      <div className="bplusCarouselTrack">
        {slides.map((slide, position) => <button key={slide.key} type="button" tabIndex={position === index ? 0 : -1} className={`bplusHero bplusSlide tone-${toneOf(slide.game)}`} onClick={() => onPlay?.(slide.game)}>
          {slide.game.iconUrl && <span className="bplusHeroBackdrop" aria-hidden="true"><img src={slide.game.iconUrl} alt="" /></span>}
          <span className="bplusHeroBody">
            <span className="bplusHeroChips">
              <span className="bplusHeroChip">{slide.chip}</span>
              <span className="bplusHeroPlatform">{SYSTEMS[slide.game.system] || PLATFORM_LABEL[slide.game.kind] || slide.game.kind}</span>
            </span>
            <strong className="bplusHeroTitle">{slide.game.name}</strong>
            <span className="bplusHeroSub">{slide.sub}</span>
            <span className="bplusHeroFoot">
              <span className="bplusHeroCta">开始游戏<ChevronIcon direction="right" size={14} /></span>
            </span>
          </span>
          {stats && <span className="bplusHeroStats">
            <span><b>{stats.games}</b><small>款可玩</small></span>
            <span><b>{stats.saves}</b><small>个存档</small></span>
            <span><b>{stats.today}</b><small>今日分钟</small></span>
          </span>}
          <HeroArt game={slide.game} />
        </button>)}
      </div>
      {count > 1 && <>
        <button type="button" className="bplusCarouselArrow prev" aria-label="上一张推荐" onClick={() => emblaApi?.scrollPrev()}>
          <ChevronIcon direction="left" />
        </button>
        <button type="button" className="bplusCarouselArrow next" aria-label="下一张推荐" onClick={() => emblaApi?.scrollNext()}>
          <ChevronIcon direction="right" />
        </button>
      </>}
    </div>
    {count > 1 && <div className="bplusCarouselDots">{slides.map((slide, dot) => <button key={slide.key} type="button" className={dot === index ? 'on' : ''} aria-label={`第 ${dot + 1} 张推荐`} aria-current={dot === index ? 'true' : undefined} onClick={() => goTo(dot)} />)}</div>}
  </section>
}

/** B+ home: continue hero, daily pick, recommended cover shelf and the newest saves. */
export function BPlusHome({ onPlay, onOpenSaves, onOpenLibrary }) {
  const games = useBPlusGames()
  const [recommendationState, setRecommendationState] = useState({ loading: true, games: [] })
  const [rows, setRows] = useState(null)
  const [dailyState, setDailyState] = useState(null)
  useEffect(() => {
    let alive = true
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list || []) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [])
  useEffect(() => {
    let alive = true
    onlineFetch('/__recommendations').then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const body = await response.json()
      if (!Array.isArray(body?.games)) throw new Error('推荐目录格式不正确')
      if (alive) setRecommendationState({ loading: false, games: body.games })
    }).catch(() => { if (alive) setRecommendationState({ loading: false, games: [], error: true }) })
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

  const recommended = recommendationState.games
  useEffect(() => { if (games?.length) setDailyState(ensureDaily(games)) }, [games])
  const dailyGame = useMemo(() => {
    if (!dailyState?.pickedKey) return games?.[0] || null
    return (games || []).find((game) => gameDayKey(game) === dailyState.pickedKey) || dailyState.pickedGame || null
  }, [dailyState, games])
  const dailyMs = dailyGame ? playtimeFor(gameDayKey(dailyGame)) : 0
  const dailyDone = Boolean(dailyState?.completedAt)
  // Ten visible minutes, or a save made today for this game: both are real local facts, nothing is estimated.
  useEffect(() => {
    if (!dailyGame || !dailyState || dailyState.completedAt) return
    const todayMs = playtimeFor(gameDayKey(dailyGame))
    if (todayMs < DAILY_GOAL_MS && !savedToday(dailyGame, rows)) return
    const result = markDailyComplete()
    if (!result.completed) return
    setDailyState(result.state)
    Toast.show({ content: '今日完成 · 潮汐值 +1', duration: 3000 })
  }, [dailyGame, dailyState, rows])
  const swapDaily = () => {
    const result = replaceDaily(games || [])
    if (!result.ok) { Toast.show({ content: result.error }); return }
    setDailyState(result.state)
  }
  // 最近游玩 is per game, not per save slot: the same title saved three times is one row.
  const recents = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const row of rows || []) {
      const key = `${row.platform}:${row.gameKey}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ row, game: resolveGameForSave(row, games || []) })
      if (out.length >= 3) break
    }
    return out
  }, [rows, games])
  const slides = useMemo(() => {
    const out = []
    const seen = new Set()
    const push = (slide) => {
      if (!slide.game) return
      const key = `${slide.game.kind}:${slide.game.file}`
      if (seen.has(key) || out.length >= 3) return
      seen.add(key)
      out.push({ ...slide, key })
    }
    const heroSlide = hero ? {
      chip: hero.row ? '继续游戏' : '开始游戏', game: hero.game,
      meta: hero.row ? `${flashSaveStamp(hero.row.at)} · ${hero.row.slot}` : '从游戏库挑一款经典',
      sub: hero.row ? (hero.row.platform === 'maopao' ? '自动备份已开启' : '存档保存在本机') : '即点即玩，无需安装',
    } : null
    // A saved game is surfaced as 继续游戏 under the carousel, so the banner stays an editorial pick.
    if (heroSlide && !hero.row) push(heroSlide)
    if (dailyGame && !(hero?.row && dailyGame === hero.game)) push({ chip: '今日一局', game: dailyGame, meta: `${SYSTEMS[dailyGame.system] || PLATFORM_LABEL[dailyGame.kind] || dailyGame.kind} · 玩一局再走`, sub: dailyGame.desc || '换一款，今天就玩它。' })
    for (const game of recommended) push({ chip: '为你推荐', game, meta: SYSTEMS[game.system] || PLATFORM_LABEL[game.kind] || game.kind, sub: game.desc || '经典老游戏，打开就能玩。' })
    if (!out.length && heroSlide) push(heroSlide)
    return out
  }, [dailyGame, hero, recommended])

  return <div className="bplusHome">
    <h1 className="uiVisuallyHidden">首页</h1>
    {rows === null ? <div className="bplusHero bplusHeroLoading" aria-label="正在读取存档" /> : slides.length
      ? <MemoHeroCarousel slides={slides} onPlay={onPlay} stats={{ games: games?.length || 0, saves: rows?.length || 0, today: Math.floor(dailyMs / 60000) }} />
      : <div className="bplusHero bplusHeroEmpty"><strong className="bplusHeroTitle">还没有游戏</strong><span className="bplusHeroSub">去游戏库添加第一款游戏</span></div>}

    {hero?.row && hero?.game && <button type="button" className="bplusResume" onClick={() => onPlay?.(hero.game)}>
      <span className={`bplusResumeArt tone-${toneOf(hero.game)}`} aria-hidden="true">
        {hero.game.iconUrl ? <img src={hero.game.iconUrl} alt="" loading="lazy" /> : initialOf(hero.game)}
      </span>
      <span className="bplusResumeText">
        <small>继续游戏</small>
        <b>{hero.game.name}</b>
        <span>{SYSTEMS[hero.game.system] || PLATFORM_LABEL[hero.game.kind] || hero.game.kind} · {flashSaveStamp(hero.row.at)} · {hero.row.slot}</span>
      </span>
      <span className="bplusResumeGo">继续 <span aria-hidden="true">→</span></span>
    </button>}

    <InstallGuideCard />

    <div className="bplusPulse">
    {dailyGame && <div className={`bplusDaily${dailyDone ? ' isDone' : ''}`}>
      <button type="button" className="bplusDailyMain" onClick={() => onPlay?.(dailyGame)}>
        <span className="bplusDailyIcon" aria-hidden="true">{dailyDone ? '✓' : '日'}</span>
        <span className="bplusDailyText"><b>今日一局 · {dailyGame.name}</b><small>{SYSTEMS[dailyGame.system] || PLATFORM_LABEL[dailyGame.kind] || dailyGame.kind} · {dailyDone ? `今日完成 · 连续 ${dailyStreak()} 天` : dailyMs > 0 ? `今天已玩 ${Math.floor(dailyMs / 60000)}/${DAILY_GOAL_MS / 60000} 分钟` : '玩满 10 分钟或完成一次存档'}</small></span>
      </button>
      <span className="bplusDailyActions">
        {!dailyState?.offset && !dailyDone && <button type="button" className="bplusDailySwap" onClick={swapDaily}>换一个</button>}
        {dailyDone && <button type="button" className="bplusDailySwap" onClick={async () => {
          const ok = await saveShareCard(buildDailyCard({ date: dailyState.dateKey, game: dailyGame, streak: dailyStreak(), completed: true }), `xiaochao-daily-${dailyState.dateKey}.png`)
          Toast.show({ content: ok ? '今日卡已保存为图片' : '无法生成今日卡' })
        }}>今日卡</button>}
      </span>
    </div>}
      <WeeklyChallengeCard />
    </div>

    <section className="bplusSection">
      <header><h2>为你推荐</h2><button type="button" onClick={onOpenLibrary}>全部 ›</button></header>
      {recommendationState.loading ? <div className="bplusSkeletonRow" aria-label="正在加载推荐" /> : recommended.length
        ? <div className="bplusShelf">{recommended.map((game, index) => <BPlusCover key={`${game.kind}:${game.file}`} game={game} index={index} onPlay={onPlay} />)}</div>
        : <Text size="meta" tone="muted">{recommendationState.error ? '精选游戏暂时无法加载，请稍后再试。' : '暂时没有精选游戏。'}</Text>}
    </section>

    <section className="bplusSection">
      <header><h2>最近游玩</h2><button type="button" onClick={onOpenSaves}>存档中心 ›</button></header>
      {recents.length ? <div className="bplusRecent">{recents.map(({ row, game }) => <button key={`${row.platform}:${row.id}`} type="button" className="bplusRecentRow" onClick={() => game ? onPlay?.(game) : onOpenSaves?.()}>
        <span className={`bplusRecentArt tone-${game ? toneOf(game) : 'teal'}`} aria-hidden="true">
          {game?.iconUrl ? <img src={game.iconUrl} alt="" loading="lazy" /> : game ? initialOf(game) : '存'}
        </span>
        <span className="bplusRecentText"><b>{game?.name || row.gameName || row.gameKey}</b><small>{PLATFORM_LABEL[row.platform] || row.platform} · {flashSaveStamp(row.at)}</small></span>
        <span className="bplusRecentPlay" aria-hidden="true">▶</span>
      </button>)}</div> : <Text size="meta" tone="muted">玩过的游戏会出现在这里。</Text>}
    </section>
  </div>
}

// Phones keep the swipeable shelf; tablets and computers use the same tabs as ordinary panels.
function readStaticStoreTabs(win = globalThis.window) {
  if (!win) return false
  const mode = win.document?.body?.dataset?.viewportMode
  const resolved = mode || viewportMode(Number(win.innerWidth) || 0, Number(win.innerHeight) || 0, Boolean(win.matchMedia?.('(pointer: coarse)').matches))
  return resolved === 'tablet' || resolved === 'desktop'
}

function useStaticStoreTabs() {
  const [staticTabs, setStaticTabs] = useState(readStaticStoreTabs)
  useEffect(() => {
    const sync = () => setStaticTabs(readStaticStoreTabs())
    window.addEventListener('xiaochao:viewportchange', sync)
    window.addEventListener('resize', sync)
    sync()
    return () => {
      window.removeEventListener('xiaochao:viewportchange', sync)
      window.removeEventListener('resize', sync)
    }
  }, [])
  return staticTabs
}

/** Keep each store mounted after its first visit so filters and loaded pages survive swipes. */
export function BPlusDiscover({ initialStore, localVersion, onLocalChange, refresher, onPlay }) {
  const staticTabs = useStaticStoreTabs()
  const [storeTab, setStoreTab] = useState(storeIndex(initialStore) >= 0 ? initialStore : 'flash-store')
  useRefresher(refresher, 'discover', () => refresher.current[storeTab]?.() ?? false)
  const [visitedStores, setVisitedStores] = useState(() => new Set([storeTab]))
  const [storeViewportRef, storeSwiper] = useEmblaCarousel({
    align: 'start',
    containScroll: false,
    duration: 18,
    watchDrag: (_api, event) => !event.target?.closest?.('button, input, textarea, select, a, [data-no-swipe]'),
  })
  const games = useBPlusGames()
  const [featuredFlash, setFeaturedFlash] = useState([])
  useEffect(() => {
    let active = true
    const featured = [
      { aliases: ['魔域2.3', '魔域23'], chip: '经典推荐' },
      { aliases: ['黄金矿工'], chip: '休闲必玩' },
      { aliases: ['炎龙传说二', '炎龙传说2'], chip: '动作精选' },
      { aliases: ['闪客快打3中文版', '闪客快打3中文'], chip: '中文经典' },
    ]
    const normalize = (name) => String(name || '').replace(/[\s·]/g, '').toLowerCase()
    Promise.all(featured.map(async ({ aliases, chip }) => {
      const query = aliases[0]
      try {
        const response = await onlineFetch(`/__flash/catalog?${new URLSearchParams({ query, page: '1' })}`)
        if (!response.ok) return null
        const body = await response.json()
        const found = (body.games || []).find((item) => aliases.some((alias) => normalize(item.name).includes(normalize(alias))))
        if (!found?.code) return null
        return { aliases, chip, game: { kind: 'flash', file: found.code, name: found.name, iconUrl: found.coverUrl || null, desc: '重温经典 Flash 游戏', local: false, src: 'flash', storeCode: found.code } }
      } catch { return null }
    })).then((results) => { if (active) setFeaturedFlash(results.filter(Boolean)) })
    return () => { active = false }
  }, [])
  const lastInitialStore = useRef(initialStore)
  useEffect(() => {
    if (storeIndex(initialStore) < 0 || lastInitialStore.current === initialStore) return
    lastInitialStore.current = initialStore
    setStoreTab(initialStore)
    setVisitedStores((visited) => visited.has(initialStore) ? visited : new Set([...visited, initialStore]))
    storeSwiper?.scrollTo(storeIndex(initialStore), true)
  }, [initialStore, storeSwiper])
  useEffect(() => {
    if (!storeSwiper) return undefined
    // A swiper created on a resize must start on the tab the user is already looking at.
    storeSwiper.scrollTo(storeIndex(storeTab), true)
    const syncStore = () => {
      const id = STORE_TABS[storeSwiper.selectedScrollSnap()]?.[0]
      if (!id) return
      setStoreTab(id)
      setVisitedStores((visited) => visited.has(id) ? visited : new Set([...visited, id]))
    }
    storeSwiper.on('select', syncStore)
    return () => storeSwiper.off('select', syncStore)
  }, [storeSwiper])
  const selectStore = useCallback((id) => {
    if (id === storeTab) return
    setVisitedStores((visited) => visited.has(id) ? visited : new Set([...visited, id]))
    setStoreTab(id)
    if (!staticTabs) storeSwiper?.scrollTo(storeIndex(id))
  }, [staticTabs, storeSwiper, storeTab])
  const onStoreTabKeyDown = (event) => {
    const index = storeIndex(storeTab)
    const last = STORE_TABS.length - 1
    const next = ({ ArrowRight: Math.min(index + 1, last), ArrowLeft: Math.max(index - 1, 0), Home: 0, End: last })[event.key] ?? index
    if (next === index) return
    event.preventDefault()
    selectStore(STORE_TABS[next][0])
    event.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus()
  }
  const discoverSlides = useMemo(() => {
    const normalize = (name) => String(name || '').replace(/[\s·]/g, '').toLowerCase()
    const local = [
      ['魔域2.3', '魔域23'], ['黄金矿工'], ['炎龙传说二', '炎龙传说2'], ['闪客快打3中文版', '闪客快打3中文'],
    ].map((aliases) => (games || []).find((item) => aliases.some((alias) => normalize(item.name).includes(normalize(alias)))))
    const requested = featuredFlash.length
      ? featuredFlash.map((entry) => local.find((game) => game && entry.aliases.some((alias) => normalize(game.name).includes(normalize(alias)))) || entry.game)
      : local.filter(Boolean)
    const chips = ['经典推荐', '休闲必玩', '动作精选', '中文经典']
    return requested.slice(0, 4).map((game, index) => ({ key: `${game.kind}:${game.file}`, chip: chips[index], game, meta: SYSTEMS[game.system] || PLATFORM_LABEL[game.kind] || game.kind, sub: game.desc || '再来一局，重温经典。' }))
  }, [games, featuredFlash])
  return <div className="bplusHome bplusDiscover">
    {discoverSlides.length > 0 && <MemoHeroCarousel slides={discoverSlides} onPlay={onPlay} />}
    <section className="bplusDiscoverCatalog" aria-label="在线游戏商城">
      <div className="bplusDiscoverStoreTabs" role="tablist" aria-label="游戏平台" onKeyDown={onStoreTabKeyDown}>
        {STORE_TABS.map(([id, label]) => <button key={id} ref={storeTab === id ? revealTab : null} type="button" role="tab" tabIndex={storeTab === id ? 0 : -1} aria-selected={storeTab === id} className={storeTab === id ? 'isActive' : ''} onClick={() => selectStore(id)}>{label}</button>)}
      </div>
      <div className={`bplusDiscoverSwiper${staticTabs ? ' isStatic' : ''}`} ref={staticTabs ? undefined : storeViewportRef}>
        <div className="bplusDiscoverSwiperTrack">
          <section className="bplusDiscoverSlide" aria-label="Flash 商城" aria-hidden={storeTab !== 'flash-store'} inert={storeTab !== 'flash-store' ? '' : undefined}>
            {visitedStores.has('flash-store') && <MemoFlashStore active={storeTab === 'flash-store'} localVersion={localVersion} onLocalChange={onLocalChange} refresher={refresher} onPlay={onPlay} layout="masonry" />}
          </section>
          <section className="bplusDiscoverSlide" aria-label="Java 商城" aria-hidden={storeTab !== 'store'} inert={storeTab !== 'store' ? '' : undefined}>
            {visitedStores.has('store') && <MemoJavaStore localVersion={localVersion} onLocalChange={onLocalChange} refresher={refresher} onPlay={onPlay} layout="masonry" />}
          </section>
          {DIRECTORY_TABS.map(([id, label]) => <section key={id} className="bplusDiscoverSlide" aria-label={label} aria-hidden={storeTab !== id} inert={storeTab !== id ? '' : undefined}>
            {visitedStores.has(id) && (SYSTEMS[id] ? <MemoHomebrewStore platform={id.toUpperCase()} localVersion={localVersion} onLocalChange={onLocalChange} refresher={refresher} onPlay={onPlay} layout="masonry" /> : <CatalogStore kind={id} refresher={refresher} onPlay={onPlay} />)}
          </section>)}
        </div>
      </div>
    </section>
  </div>
}
