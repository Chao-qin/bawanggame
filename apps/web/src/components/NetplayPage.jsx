import { useEffect, useMemo, useRef, useState } from 'react'
import { FLASH_GAMES } from '../flash-games.js'
import { useLocalFlash, useLocalRoms, useServerGames } from '../lobby-data.js'
import { prefersReducedMotion } from '../motion.js'
import {
  buildHubGames, filterHubGames, filterHubRooms, HUB_PLATFORMS, HUB_PLATFORM_LABEL, hubGameForRoom,
  lobbyUrl, readLobbyMessage, roomsForHubGame, searchHubGameCatalog,
} from '../netplay-lobby.js'
import { probePlayRoom } from '../netplay.js'
import { Chip } from './Chip.js'
import { LibraryGameEntry } from './GameEntry.jsx'
import { Sheet } from './Sheet.jsx'
import './netplay-page.css'

const ROOM_CODE = /^[a-z0-9]{6}$/

function glyphOf(name) {
  const chars = [...String(name || '').trim()]
  return chars[0] ? chars[0].toUpperCase() : '游'
}

function Cover({ game, className = '', live = 0 }) {
  const platform = game?.platform || 'UNKNOWN'
  return <span className={`nlCover ${className} tone-${platform}`} aria-hidden="true">
    {game?.iconUrl && <img src={game.iconUrl} alt="" loading="lazy" decoding="async" draggable={false} onError={(event) => {
      event.currentTarget.style.display = 'none'
      const glyph = event.currentTarget.nextElementSibling
      if (glyph) glyph.style.display = 'grid'
    }} />}
    <span className="nlCoverGlyph" style={game?.iconUrl ? { display: 'none' } : undefined}>{glyphOf(game?.name)}</span>
    {platform && <span className="nlCoverPlatform">{platform}</span>}
    {live > 0 && <span className="nlCoverLive">{live} 房</span>}
  </span>
}

function SeatDots({ room }) {
  return <span className="nlSeatDots" aria-hidden="true">
    {Array.from({ length: Math.max(0, Math.min(4, Number(room.max) || 4)) }, (_, index) => <i key={index} className={index < Number(room.count || 0) ? 'on' : ''} />)}
  </span>
}

function RoomCard({ room, game, onOpen, onJoin }) {
  const players = room.players.length
    ? room.players.slice(0, 3).map((player, index) => <span key={`${player.name}-${index}`} className="nlPlayerChip">{index === 0 ? <i>房主</i> : null}{player.name}</span>)
    : <span className="nlPlayerChip">{room.count} 人</span>
  return <article className="nlRoomCard">
    <button type="button" className="nlRoomMain" onClick={onOpen} aria-label={`${game.name}，房间 ${room.id}，${room.count}/${room.max} 人`}>
      <Cover game={game} className="nlRoomCover" />
      <span className="nlRoomInfo">
        <span className="nlRoomTitleLine"><h3>{game.name}</h3><span className="nlRoomCode">{room.id}</span></span>
        <span className="nlRoomSub">{game.platform ? `${game.platform} · ` : ''}房主 {room.players[0]?.name || '房主'} · {room.count >= room.max ? '已满' : `还差 ${room.max - room.count} 人`}</span>
        <span className="nlRoomPeople"><SeatDots room={room} />{players}{room.players.length > 3 && <span className="nlPlayerChip">+{room.players.length - 3}</span>}</span>
      </span>
    </button>
    <div className="nlRoomSide">
      <span className="nlRoomCount">{room.count}/{room.max} 人</span>
      <button type="button" className="nlJoin" onClick={onJoin}>加入</button>
    </div>
  </article>
}

/** 联机大厅: browse/search games and live rooms, create a room or join any room by its six-character code. The join
 *  sheet detects the room's page on the server, so players never need to know which sync mode a room uses. */
export function NetplayPage({ onPlay, onOpenFlashRoom, onOpenFlashGames, onOpenClassicGames, onOpenFrameRoom }) {
  const [lobbyStatus, setLobbyStatus] = useState('connecting')
  const [rooms, setRooms] = useState([])
  const [lobbyRetry, setLobbyRetry] = useState(0)
  const [query, setQuery] = useState('')
  const [platform, setPlatform] = useState('all')
  const [sheet, setSheet] = useState(null)
  const [gameQuery, setGameQuery] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [codePass, setCodePass] = useState('')
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')
  const shelfRef = useRef(null)
  const [shelfEdges, setShelfEdges] = useState({ prev: true, next: false })

  const serverGames = useServerGames('libretro')
  const localFlash = useLocalFlash(true)
  const localRoms = useLocalRoms(true)

  const games = useMemo(() => buildHubGames({
    flash: FLASH_GAMES,
    localFlash: localFlash.games,
    libretro: serverGames.games,
    localRoms: localRoms.games,
  }), [localFlash.games, serverGames.games, localRoms.games])

  // Read-only public directory. Reconnects with backoff; a manual retry bumps lobbyRetry to start a fresh socket.
  useEffect(() => {
    let alive = true
    let retry = 0
    let retryTimer = 0
    let ws = null
    const schedule = () => {
      if (!alive) return
      setLobbyStatus('reconnecting')
      retry = Math.min(retry + 1, 5)
      retryTimer = setTimeout(connect, Math.min(6000, 600 * 2 ** (retry - 1)))
    }
    const connect = () => {
      if (!alive) return
      setLobbyStatus((current) => (current === 'live' ? 'reconnecting' : current === 'connecting' ? 'connecting' : 'reconnecting'))
      let current
      let ping = 0
      try { current = new WebSocket(lobbyUrl()) } catch { schedule(); return }
      ws = current
      current.onopen = () => {
        if (!alive || ws !== current) { try { current.close() } catch {} ; return }
        retry = 0
        setLobbyStatus('live')
        ping = setInterval(() => {
          if (current.readyState === WebSocket.OPEN) current.send(JSON.stringify({ t: 'ping' }))
        }, 25_000)
      }
      current.onmessage = (event) => {
        if (!alive || ws !== current) return
        const message = readLobbyMessage(event.data)
        if (!message || message.type !== 'lobby') return
        // Shared control is the only lobby mode; older servers may still include bt rooms, so filter defensively.
        setRooms(message.rooms.filter((room) => room.mode === 'stream'))
        setLobbyStatus('live')
      }
      current.onerror = () => { try { current.close() } catch {} }
      current.onclose = () => {
        clearInterval(ping)
        if (!alive || ws !== current) return
        ws = null
        schedule()
      }
    }
    connect()
    return () => {
      alive = false
      clearTimeout(retryTimer)
      try { ws?.close() } catch {}
    }
  }, [lobbyRetry])

  const searching = Boolean(query.trim())
  const catalogErrors = [serverGames.error, localFlash.error, localRoms.error].filter(Boolean)
  const retryCatalog = () => {
    serverGames.refresh?.()
    localFlash.refresh?.()
    localRoms.refresh?.()
  }
  const visibleRooms = useMemo(() => filterHubRooms(rooms, games, query), [rooms, games, query])
  const visibleGames = useMemo(() => filterHubGames(games, rooms, { query, platform }), [games, rooms, query, platform])
  const platformTabs = useMemo(() => ['all', ...HUB_PLATFORMS.filter((id) => games.some((game) => game.platform === id))], [games])
  const pickerGames = useMemo(() => searchHubGameCatalog(games, gameQuery), [games, gameQuery])
  const noResults = searching && visibleRooms.length === 0 && visibleGames.length === 0

  const updateShelfEdges = () => {
    const shelf = shelfRef.current
    if (!shelf) return
    const max = shelf.scrollWidth - shelf.clientWidth
    const next = { prev: shelf.scrollLeft <= 2, next: max <= 2 || shelf.scrollLeft >= max - 2 }
    setShelfEdges((current) => (current.prev === next.prev && current.next === next.next ? current : next))
  }

  useEffect(() => {
    updateShelfEdges()
    const shelf = shelfRef.current
    if (!shelf) return undefined
    const onScroll = () => updateShelfEdges()
    shelf.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      shelf.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [visibleGames, searching])

  const scrollShelf = (direction) => {
    const shelf = shelfRef.current
    const card = shelf?.querySelector('.nlGameCard')
    if (!card) return
    const gap = parseFloat(getComputedStyle(shelf).columnGap) || 12
    shelf.scrollBy({ left: (card.getBoundingClientRect().width + gap) * 2 * direction, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  const openSheet = (next) => {
    setError('')
    if (next.type === 'create') setGameQuery('')
    if (next.type === 'code') { setCodeInput(''); setCodePass('') }
    setSheet(next)
  }
  const closeSheet = () => { setSheet(null); setError('') }
  const enterRoom = (code) => {
    closeSheet()
    onOpenFlashRoom?.(code)
  }
  const hostGame = (game) => {
    setSheet(null)
    setError('')
    if (game?.platform === 'FLASH') {
      if (game?.game && onPlay) { onPlay(game.game); return }
      onOpenFlashGames?.()
      return
    }
    if (game?.file) {
      const system = game.game?.system || { FC: 'nes', GB: 'gb', GBC: 'gbc', GBA: 'gba' }[game.platform] || 'nes'
      onOpenFrameRoom?.({ mode: 'create', file: game.file, name: game.name, local: game.local === true, system, tab: system })
      return
    }
    onOpenClassicGames?.()
  }
  const clearFilters = () => {
    setQuery('')
    setPlatform('all')
  }

  const submitCode = async (event) => {
    event.preventDefault()
    if (joining) return
    const code = codeInput.trim().toLowerCase()
    if (!ROOM_CODE.test(code)) {
      setError('请输入房主发来的六位房间号（字母和数字）。')
      return
    }
    setError('')
    setJoining(true)
    try {
      const room = await probePlayRoom({ room: code, pass: codePass })
      if (room.mode === 'frames') {
        closeSheet()
        onOpenFrameRoom?.({ mode: 'join', room: code, pass: codePass, auto: true })
      } else {
        closeSheet()
        onOpenFlashRoom?.(code, { pass: codePass, auto: true })
      }
    } catch (why) {
      setError(why?.message || '暂时无法加入这个房间，请稍后再试。')
    } finally {
      setJoining(false)
    }
  }

  const sheetHead = (kicker, title) => <div className="nlSheetHead">
    <div>
      <span className="nlSheetKicker">{kicker}</span>
      <h2 className="nlSheetTitle">{title}</h2>
    </div>
    <button type="button" className="nlSheetClose" onClick={closeSheet} aria-label="关闭">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>
  </div>

  const pickerHTML = () => {
    if (!pickerGames.length) return <div className="nlPickEmpty">没有找到这个游戏，换个关键词试试。</div>
    return pickerGames.map((game) => <button key={game.key} type="button" className="nlPickRow" onClick={() => { setError(''); setSheet({ type: 'create', game }) }}>
      <Cover game={game} className="nlPickCover" />
      <span className="nlPickText"><b>{game.name}</b><small>{game.platform} · {game.tag}</small></span>
      <span className="nlPickGo">选择</span>
    </button>)
  }

  const renderSheet = () => {
    if (!sheet) return null
    if (sheet.type === 'code') {
      return <>
        {sheetHead('联机大厅', '输入房间号')}
        <div className="nlSheetBody">
          <p className="nlSheetHint">输入房主发来的六位房间号，申请加入后等待房主同意即可开始。</p>
          <form className="nlForm" onSubmit={submitCode}>
            <label className="nlField"><span>房间号</span>
              <input className="mono" value={codeInput} maxLength={6} autoCapitalize="none" autoComplete="off" spellCheck={false}
                placeholder="例如 a7k2m9" onChange={(event) => { setCodeInput(event.target.value.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()); setError('') }} />
            </label>
            <label className="nlField"><span>房间密码（可选）</span>
              <input value={codePass} type="password" maxLength={80} autoComplete="off" placeholder="没有密码可以不填"
                onChange={(event) => { setCodePass(event.target.value); setError('') }} />
            </label>
            {error && <div className="nlError" role="alert">{error}</div>}
            <div className="nlActions">
              <button type="submit" className="nlPrimary grow" disabled={joining}>{joining ? '正在查找房间…' : '加入房间'}</button>
            </div>
          </form>
        </div>
      </>
    }
    if (sheet.type === 'create') {
      if (!sheet.game) {
        return <>
          {sheetHead('联机大厅', '创建房间')}
          <div className="nlSheetBody">
            <p className="nlSheetHint">先选一个要一起玩的游戏，再创建房间邀请朋友加入。</p>
            <label className="nlPickSearch">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
              <input value={gameQuery} maxLength={30} autoComplete="off" spellCheck={false} placeholder="搜索游戏名或平台" aria-label="搜索要创建房间的游戏" onChange={(event) => setGameQuery(event.target.value)} />
            </label>
            <div className="nlPickList">{pickerHTML()}</div>
          </div>
        </>
      }
      const game = sheet.game
      return <>
        {sheetHead('联机大厅', '创建房间')}
        <div className="nlSheetBody">
          <div className="nlSelected">
            <Cover game={game} className="nlSelectedCover" />
            <div className="nlSelectedText"><b>{game.name}</b><small>{game.platform} · {game.tag}</small></div>
            <button type="button" className="nlGhost nlSlim" onClick={() => { setError(''); setSheet({ type: 'create', game: null }); setGameQuery('') }}>更换</button>
          </div>
          <div className="nlStatusNote">{game.platform === 'FLASH'
            ? '进入游戏后在工具栏点「共享」创建房间，把房间号发给朋友，他们就能输入房间号申请加入。'
            : '创建房间后把房间号发给朋友；朋友输入房间号申请加入，到齐后由房主点「开始游戏」，所有人一起进入游戏。'}</div>
          <div className="nlActions">
            <button type="button" className="nlPrimary grow" onClick={() => hostGame(game)}>{game.platform === 'FLASH' ? '开始游戏并创建房间' : '创建房间'}</button>
            <button type="button" className="nlGhost" onClick={closeSheet}>取消</button>
          </div>
        </div>
      </>
    }
    if (sheet.type === 'game') {
      const game = sheet.game
      const gameRooms = roomsForHubGame(rooms, game)
      return <>
        {sheetHead(game.synthetic ? '房间' : '游戏详情', game.name)}
        <div className="nlSheetBody">
          <div className="nlGameHero">
            <Cover game={game} className="nlGameHeroCover" />
            <div className="nlGameHeroText">
              {game.platform && <span className="nlPlatformTag">{game.platform}</span>}
              <h3>{game.name}</h3>
              <p>{game.desc || (game.platform === 'FLASH' ? '房主运行游戏，朋友一起操作。' : '大家各自运行同款游戏，按键实时同步。')}</p>
            </div>
          </div>
          {game.platform === 'FLASH' ? <div className="nlSheetBody" style={{ gap: 7 }}>
            <div className="nlSectionRow">
              <b>正在联机</b>
              <span className="nlSectionHint">{gameRooms.length} 个公开房间</span>
            </div>
            <div className="nlRoomRows">
              {gameRooms.length
                ? gameRooms.map((room) => <div key={`${room.id}-${room.createdAt}`} className="nlRoomRow">
                  <div className="nlRoomRowText"><b>房主 {room.players[0]?.name || '房主'}</b><small>房间 {room.id} · {room.count}/{room.max} 人</small></div>
                  <button type="button" className="nlJoin" onClick={() => enterRoom(room.id)}>加入</button>
                </div>)
                : <div className="nlSheetEmpty">还没有人开这个游戏的房间，你可以开第一个。</div>}
            </div>
          </div> : <div className="nlStatusNote">点「创建房间」先组好队伍，朋友输入房间号加入并等待你点开始；也可以在上方「输入房间号」加入。</div>}
          {!game.synthetic && <div className="nlActions">
            <button type="button" className="nlPrimary grow" onClick={() => { setError(''); setSheet({ type: 'create', game }) }}>{game.platform === 'FLASH' ? '用这个游戏创建房间' : '创建房间'}</button>
          </div>}
        </div>
      </>
    }
    return null
  }

  const reconnecting = lobbyStatus === 'reconnecting'
  const statusLabel = lobbyStatus === 'live' ? '实时更新' : lobbyStatus === 'connecting' ? '正在连接' : '重连中'

  return <div className="netplayLobby nlPage">
    <header className="nlHead">
      <div className="nlTitleRow">
        <h1 className="nlTitle">联机大厅</h1>
        <span className={`nlLive${reconnecting ? ' is-offline' : ''}`} role="status">
          <i aria-hidden="true" /><span>{statusLabel}</span>
        </span>
      </div>
      <p className="nlLede">选一个想一起玩的游戏，创建房间或输入房间号，和队友一起玩。</p>
    </header>

    {reconnecting && <div className="nlReconnect" role="alert">
      <span><b>大厅连接断开，正在重连。</b> 房间列表可能不是最新的。</span>
      <button type="button" className="nlGhost nlSlim" onClick={() => setLobbyRetry((value) => value + 1)}>立即重连</button>
    </div>}

    <section className="nlSearchArea" aria-label="搜索和房间操作">
      <div className="nlSearchRow">
        <label className="nlSearchBox">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
          <input value={query} maxLength={40} autoComplete="off" spellCheck={false} placeholder="搜索游戏、平台或房主" aria-label="搜索游戏、平台或房主" onChange={(event) => setQuery(event.target.value)} />
          {query && <button type="button" className="nlSearchClear" aria-label="清空搜索" onClick={() => setQuery('')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>}
        </label>
        <button type="button" className="nlGhost" onClick={() => openSheet({ type: 'code' })}>输入房间号</button>
        <button type="button" className="nlPrimary" onClick={() => openSheet({ type: 'create', game: null })}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>创建房间
        </button>
      </div>
    </section>

    {noResults ? <div className="nlSearchEmpty">
      <span className="nlEmptyMark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /><path d="M8.5 11h5" /></svg></span>
      <b>没有找到“{query.trim()}”相关的游戏或房间</b>
      <p>试试游戏名、平台（FLASH / FC / GB / GBC / GBA）或房主名字。</p>
      <button type="button" className="nlGhost nlSlim" onClick={clearFilters}>清空搜索</button>
    </div> : <>
      {(!searching || visibleRooms.length > 0) && <section className="nlSection" aria-labelledby="nlRoomsTitle">
        <div className="nlSectionHead">
          <h2 className="nlSectionTitle" id="nlRoomsTitle"><span>{searching ? '匹配的房间' : '正在联机'}</span> <span className="nlCount">{visibleRooms.length}</span></h2>
          <p className="nlSectionHint">公开且有空位的房间，点「加入」申请进入。</p>
        </div>
        <div className="nlRoomGrid">
          {visibleRooms.length === 0
            ? <div className="nlEmpty">
                <span className="nlEmptyMark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="2.6" /><path d="M4.2 18.5c.5-2.5 2.3-4 4.8-4s4.3 1.5 4.8 4" /><circle cx="17" cy="9.2" r="2.1" /><path d="M15.8 14.6c2.2-.1 3.8 1.2 4.3 3.4" /></svg></span>
                <div className="nlEmptyText">
                  <b>{lobbyStatus === 'connecting' ? '正在获取公开房间…' : '现在还没有公开房间'}</b>
                  <p>{lobbyStatus === 'connecting' ? '连接联机大厅中。' : '选一个想玩的游戏，开个房间等朋友进来。'}</p>
                </div>
                {lobbyStatus !== 'connecting' && <button type="button" className="nlGhost nlSlim" onClick={() => openSheet({ type: 'create', game: null })}>创建房间</button>}
              </div>
              : visibleRooms.map((room) => {
                const game = hubGameForRoom(room, games)
                return <RoomCard key={`${room.id}-${room.createdAt}`} room={room} game={game}
                  onOpen={() => openSheet({ type: 'game', game })}
                  onJoin={() => enterRoom(room.id)} />
              })}
        </div>
      </section>}

      <section className="nlSection" aria-labelledby="nlGamesTitle">
        <div className="nlSectionHead">
          <div className="nlSectionRow">
            <div>
              <h2 className="nlSectionTitle" id="nlGamesTitle"><span>{searching ? '匹配的游戏' : '可以联机的游戏'}</span> <span className="nlCount">{visibleGames.length}</span></h2>
              <p className="nlSectionHint">选一个游戏，点开就能看房间或开房。</p>
            </div>
            {!searching && platformTabs.length > 1 && <div className="nlTabs" role="group" aria-label="按平台筛选">
              {platformTabs.map((id) => <Chip key={id} selected={platform === id} onClick={() => setPlatform(id)}>{HUB_PLATFORM_LABEL[id]}</Chip>)}
            </div>}
          </div>
        </div>
        {catalogErrors.length > 0 && <div className="nlCatalogNotice" role="status">
          <span>{catalogErrors.join('；')}</span>
          <button type="button" className="nlGhost nlSlim" onClick={retryCatalog}>重试</button>
        </div>}
        {searching
          ? <div className="nlResults">
              {visibleGames.length === 0
                ? <div className="nlSheetEmpty">没有匹配这个关键词的游戏。</div>
                : visibleGames.map((game) => {
                  const live = roomsForHubGame(rooms, game).length
                  return <button key={game.key} type="button" className="nlResultRow" onClick={() => openSheet({ type: 'game', game })}>
                    <Cover game={game} className="nlResultCover" />
                    <span className="nlResultText"><b>{game.name}</b><small>{game.platform}{game.desc ? ` · ${game.desc}` : ''}</small></span>
                    <span className="nlResultMeta">
                      {live ? <span className="isLive"><i className="nlLiveDot" />{live} 个房间</span> : <span>可开局</span>}
                      <span>点击查看</span>
                    </span>
                  </button>
                })}
            </div>
          : <div className="nlShelfWrap library">
              <button type="button" className="nlShelfArrow nlShelfPrev" aria-label="向前看游戏" disabled={shelfEdges.prev} onClick={() => scrollShelf(-1)}>‹</button>
              <div className="nlShelf libraryCompactGrid" ref={shelfRef}>
                {visibleGames.map((game) => {
                  const live = roomsForHubGame(rooms, game).length
                  return <LibraryGameEntry key={game.key} game={game} className="nlGameCard"
                    meta={`${game.platform || '游戏'} · ${live ? `${live} 个房间进行中` : '可开局'}`}
                    ariaLabel={`${game.name}，${live ? `${live} 个房间进行中` : '可以开房'}`}
                    onOpen={() => openSheet({ type: 'game', game })} />
                })}
              </div>
              <button type="button" className="nlShelfArrow nlShelfNext" aria-label="向后看游戏" disabled={shelfEdges.next} onClick={() => scrollShelf(1)}>›</button>
            </div>}
      </section>
    </>}

    <Sheet open={Boolean(sheet)} label={sheet?.type === 'create' ? '创建房间' : sheet?.type === 'code' ? '输入房间号' : sheet?.game?.name || '游戏详情'} onClose={closeSheet} className="nlSheet">
      {renderSheet()}
    </Sheet>
  </div>
}
