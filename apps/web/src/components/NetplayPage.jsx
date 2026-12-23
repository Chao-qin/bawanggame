import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { copyText } from '../clipboard.js'
import { prefersReducedMotion } from '../motion.js'
import { NETPLAY_MODES, NETPLAY_NETS, netplayUrl, readNetplayMessage, roomCode } from '../netplay.js'
import {
  bestLobbyMatch, LOBBY_FILTERS, LOBBY_MODE_LABEL, LOBBY_SORTS, LOBBY_SORT_LABEL, lobbyRoomSubtitle, lobbyStats,
  lobbyUrl, readLobbyMessage, searchLobbyRooms,
} from '../netplay-lobby.js'
import { readProfile } from '../profile.js'
import { markNetplayRoom, readNetplay } from '../netplay-local.js'
import { Badge } from './Badge.js'
import { Chip } from './Chip.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'
import './netplay-lobby.css'

const MODE_LABEL = { create: '创建房间', join: '加入房间', near: '与附近的人玩' }
const LOBBY_FILTER_LABEL = { all: '全部', bt: 'Java 蓝牙', stream: '共享控制' }

function savedName() {
  try { return localStorage.getItem('btname') || '' } catch { return '' }
}

function scrollToNode(node) {
  node?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
}

function personInitial(name) {
  const value = String(name || '').trim()
  return value ? [...value][0].toUpperCase() : '?'
}

function RoomCard({ room, onJoin }) {
  return <article className={`netplayRoom netplayRoom--${room.mode}`} data-room-mode={room.mode}>
    <header className="netplayRoomHead">
      <Badge tone={room.mode === 'bt' ? 'accent' : 'info'}>{LOBBY_MODE_LABEL[room.mode]}</Badge>
      <span className="netplayRoomCount" aria-label={`${room.count} / ${room.max} 人`}>{room.count}/{room.max}</span>
    </header>
    <div className="netplayRoomTitle">
      <b>{room.mode === 'bt' ? room.id : `房间 ${room.id}`}</b>
      <small>{lobbyRoomSubtitle(room)}</small>
    </div>
    <div className="netplayRoomPeople">
      {room.players.length
        ? room.players.slice(0, 3).map((player, index) => <span key={`${player.name}-${index}`} className="netplayPerson">
          {player.role === 'host' && <i aria-hidden="true">房主</i>}{player.name}
        </span>)
        : <span className="netplayPerson">{room.count} 人</span>}
      {room.players.length > 3 && <span className="netplayPerson">+{room.players.length - 3}</span>}
    </div>
    <div className="netplayRoomFoot">
      <span className="netplaySeatDots" aria-hidden="true">
        {Array.from({ length: room.max }, (_, index) => <i key={index} className={index < room.count ? 'isOn' : ''} />)}
      </span>
      {room.pending > 0 && <small className="netplayRoomPending">{room.pending} 人待确认</small>}
      <Button size="small" color="primary" onClick={() => onJoin(room)}>加入</Button>
    </div>
  </article>
}

/** L1 联机大厅: an overall visual lobby for Java Bluetooth rooms and shared-control rooms. The public room directory
 *  comes from the read-only /__lobby WebSocket; entering a room still uses the existing /__bt and /__play services. */
export function NetplayPage({ onOpenGames, onOpenFlashGames, onOpenClassicGames, onOpenFlashRoom }) {
  const [lobbyStatus, setLobbyStatus] = useState('connecting')
  const [rooms, setRooms] = useState([])
  const [lobbyRetry, setLobbyRetry] = useState(0)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('match')
  const [matchMode, setMatchMode] = useState('all')
  const [matchQuery, setMatchQuery] = useState('')
  const [matchNotice, setMatchNotice] = useState(null)
  const [mode, setMode] = useState('create')
  const [name, setName] = useState(() => savedName() || readProfile().name)
  const [createRoom, setCreateRoom] = useState(() => roomCode())
  const [createPass, setCreatePass] = useState(() => String(Math.floor(Math.random() * 9000) + 1000))
  const [joinRoom, setJoinRoom] = useState('')
  const [joinPass, setJoinPass] = useState('')
  const room = mode === 'create' ? createRoom : joinRoom
  const pass = mode === 'create' ? createPass : joinPass
  const [net, setNet] = useState('auto')
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [peers, setPeers] = useState({ count: 0, list: [], names: null })
  const [addr, setAddr] = useState('')
  const [notice, setNotice] = useState('')
  const [flashInvite, setFlashInvite] = useState('')
  const [flashError, setFlashError] = useState('')
  const actionRef = useRef(null)
  const socket = useRef(null)
  const handshake = useRef(0)
  const active = status === 'ready' || status === 'connecting'
  const stopHandshake = () => clearTimeout(handshake.current)

  // Live public directory. Reconnects with backoff; a manual retry bumps lobbyRetry to start a fresh connection.
  useEffect(() => {
    let alive = true
    let retry = 0
    let retryTimer = 0
    let pingTimer = 0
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
        pingTimer = ping
      }
      current.onmessage = (event) => {
        if (!alive || ws !== current) return
        const message = readLobbyMessage(event.data)
        if (!message || message.type !== 'lobby') return
        setRooms(message.rooms)
        setLobbyStatus('live')
      }
      current.onerror = () => { try { current.close() } catch {} }
      current.onclose = () => {
        clearInterval(ping)
        if (pingTimer === ping) pingTimer = 0
        // A stale socket closing after a newer connection started must not touch the new ping or reconnect.
        if (!alive || ws !== current) return
        ws = null
        schedule()
      }
    }
    connect()
    return () => {
      alive = false
      clearTimeout(retryTimer)
      clearInterval(pingTimer)
      try { ws?.close() } catch {}
    }
  }, [lobbyRetry])

  const close = () => {
    const previous = socket.current
    socket.current = null
    previous?.close()
    stopHandshake()
    setStatus('idle')
    setError('')
    setNotice('')
    setAddr('')
    setPeers({ count: 0, list: [], names: null })
  }
  useEffect(() => () => {
    stopHandshake()
    const previous = socket.current
    socket.current = null
    previous?.close()
  }, [])

  const openRoomConnection = ({ nextMode, nextRoom, nextPass, nextName, nextNet, successNotice = '已进入房间大厅' }) => {
    const cleanName = String(nextName || '').trim()
    if (!cleanName || (nextMode !== 'near' && !String(nextRoom || '').trim())) {
      setError(!cleanName ? '请填写游戏里的名字。' : '请填写房间名称。')
      return false
    }
    if (cleanName !== name) setName(cleanName)
    close()
    setError('')
    setNotice('')
    setStatus('connecting')
    try { localStorage.setItem('btname', cleanName) } catch {}
    const url = netplayUrl({ mode: nextMode, room: nextMode === 'near' ? '' : String(nextRoom).trim(), pass: nextMode === 'near' ? '' : (nextPass || ''), name: cleanName, net: nextNet, addr })
    let ws
    try { ws = new WebSocket(url) } catch (why) { setError(why?.message || '无法连接联机服务'); setStatus('error'); return false }
    socket.current = ws
    const fail = (message) => {
      if (socket.current !== ws) return
      close()
      setError(message)
      setStatus('error')
    }
    handshake.current = setTimeout(() => fail('连接超时，请检查网络后重试。'), 12_000)
    ws.onmessage = (event) => {
      if (socket.current !== ws) return
      const message = readNetplayMessage(event.data)
      if (!message) return
      if (message.type === 'ready') { stopHandshake(); setAddr(message.addr); setStatus('ready'); setNotice(successNotice); markNetplayRoom(); return }
      if (message.type === 'peers') { setPeers({ count: message.count, list: message.list, names: message.names || null }); return }
      if (message.type === 'error') fail(message.message)
    }
    ws.onerror = () => fail('联机服务连接失败，请检查网络。')
    ws.onclose = () => fail('连接已断开，可以重新进入。')
    return true
  }

  const connect = (event) => {
    event.preventDefault()
    if (active) return
    openRoomConnection({ nextMode: mode, nextRoom: room, nextPass: pass, nextName: name, nextNet: net, successNotice: '已进入房间大厅' })
  }

  const copyRoom = async () => {
    try {
      await copyText(`房间：${room}\n密码：${pass}\n名字：${name}`)
      setNotice('房间信息已复制')
    } catch {
      setNotice('复制失败，请手动记录房间和密码')
    }
  }

  const selectGame = () => {
    if (socket.current && status === 'ready') {
      const current = socket.current
      // Retain the lobby seat until the emulator joins, with a short hard expiry.
      const settings = { mode: mode === 'create' ? 'join' : mode, room, pass, name, expiresAt: Date.now() + 120_000 }
      try {
        sessionStorage.setItem('xiaochao.java-room-handoff', JSON.stringify(settings))
        socket.current = null
        const finish = () => {
          clearTimeout(timer)
          window.removeEventListener('xiaochao:java-room-joined', finish)
          current.close()
        }
        const timer = setTimeout(() => {
          try { sessionStorage.removeItem('xiaochao.java-room-handoff') } catch {}
          finish()
        }, 120_000)
        window.addEventListener('xiaochao:java-room-joined', finish, { once: true })
      } catch { close() }
    }
    onOpenGames?.()
  }

  const chooseMode = (nextMode) => {
    if (active) { setNotice('请先离开当前房间'); return }
    setMode(nextMode)
    setError('')
    setNotice('')
    requestAnimationFrame(() => scrollToNode(actionRef.current))
  }

  const openFlashRoom = (code = '') => {
    if (onOpenFlashRoom) onOpenFlashRoom(code)
    else setFlashError('当前无法打开共享房间页面。')
  }

  const joinLobbyRoom = (item) => {
    if (item.mode === 'stream') { openFlashRoom(item.id); return }
    if (active) { setNotice('请先离开当前房间'); return }
    setMode('join')
    setJoinRoom(item.id)
    setJoinPass('')
    setError('')
    setNotice(`已选择房间「${item.id}」，确认名字后点「加入房间」`)
    requestAnimationFrame(() => scrollToNode(actionRef.current))
  }

  const submitFlash = (event) => {
    event.preventDefault()
    const code = flashInvite.trim().toLowerCase()
    if (!/^[a-z0-9]{6}$/.test(code)) {
      setFlashError('请输入房主发来的六位房间号（字母和数字）。')
      return
    }
    setFlashError('')
    openFlashRoom(code)
  }

  const createMatchRoom = () => {
    if (active) return
    if (lobbyStatus !== 'live') { setMatchNotice({ tone: 'error', text: '大厅还没连接好，稍后再试。' }); return }
    const created = roomCode()
    setMode('create')
    setCreateRoom(created)
    setCreatePass('')
    setError('')
    setNotice('')
    setMatchNotice({ tone: 'success', text: `已创建并进入公开房间「${created}」，其他玩家点「快速匹配」就会匹配到这里。` })
    openRoomConnection({
      nextMode: 'create', nextRoom: created, nextPass: '', nextName: name.trim() || readProfile().name || '玩家', nextNet: net,
      successNotice: '公开匹配房间已就绪，等待其他玩家加入',
    })
    requestAnimationFrame(() => scrollToNode(actionRef.current))
  }

  const startMatch = () => {
    if (active) { setMatchNotice({ tone: 'error', text: '你已经在房间里，请先离开当前房间再快速匹配。' }); return }
    if (lobbyStatus !== 'live') { setMatchNotice({ tone: 'error', text: '大厅还没连接好，稍后再试。' }); return }
    setFlashError('')
    const best = bestLobbyMatch(rooms, { mode: matchMode, query: matchQuery })
    if (best) {
      if (best.mode === 'stream') {
        setMatchNotice({ tone: 'success', text: `匹配到共享房间「${best.id}」（${best.count}/${best.max} 人），正在打开加入页…` })
        openFlashRoom(best.id)
        return
      }
      setMode('join')
      setJoinRoom(best.id)
      setJoinPass('')
      setError('')
      setNotice('')
      setMatchNotice({ tone: 'success', text: `匹配成功：加入「${best.id}」（${best.count}/${best.max} 人，还差 ${best.max - best.count} 人）` })
      openRoomConnection({
        nextMode: 'join', nextRoom: best.id, nextPass: '', nextName: name.trim() || readProfile().name || '玩家', nextNet: net,
        successNotice: `已匹配并进入房间「${best.id}」`,
      })
      requestAnimationFrame(() => scrollToNode(actionRef.current))
      return
    }
    if (matchMode === 'bt') { createMatchRoom(); return }
    setMatchNotice({
      tone: 'empty',
      text: matchMode === 'stream'
        ? '暂时没有可加入的共享房间。可以自己主持一个 Flash / 经典主机游戏，开启共享后再让朋友匹配加入。'
        : '没有找到符合条件的公开房间。可以创建一个公开 Java 房间等人加入，或主持一个共享游戏。',
    })
  }

  const clearRoomFilters = () => {
    setFilter('all')
    setSearch('')
    setSort('match')
  }

  const stats = lobbyStats(rooms)
  const visibleRooms = searchLobbyRooms(rooms, { mode: filter, query: search, sort })
  const matchedPreview = bestLobbyMatch(rooms, { mode: matchMode, query: matchQuery })
  const myNetplay = readNetplay().count
  const label = MODE_LABEL[mode]
  const seatPeople = (peers.list.length ? peers.list : (addr ? [addr] : [])).map((peerAddr) => ({
    addr: peerAddr,
    me: peerAddr === addr,
    name: peerAddr === addr ? (name.trim() || '我') : (peers.names?.[peerAddr] || `玩家 ${peerAddr.slice(-4)}`),
  }))
  const seatSlots = Array.from({ length: 8 }, (_, index) => seatPeople[index] || null)

  return <div className="settingsPage netplayLobby">
    <SurfaceCard padding="md" className="netplayHero">
      <div className="netplayHeroHead">
        <div>
          <span className="netplayKicker">PLAY TOGETHER</span>
          <Text as="h2" size="heading">联机大厅</Text>
          <Text size="meta" tone="muted">Java 蓝牙房间与 Flash / 经典主机共享房间的总览。公开、未满的房间实时显示在这里。</Text>
        </div>
        <span className={`netplayLive is-${lobbyStatus}`} role="status">
          <i aria-hidden="true" />
          {lobbyStatus === 'live' ? '实时更新' : lobbyStatus === 'connecting' ? '正在连接' : '重连中'}
        </span>
      </div>
      <div className="netplayStats" aria-label="大厅概览">
        <div><b>{stats.rooms}</b><span>公开房间</span></div>
        <div><b>{stats.players}</b><span>在线玩家</span></div>
        <div><b>{stats.bt}</b><span>Java 蓝牙</span></div>
        <div><b>{stats.stream}</b><span>共享控制</span></div>
        <div><b>{stats.openSeats}</b><span>空余座位</span></div>
        <div><b>{myNetplay}</b><span>我的联机</span></div>
      </div>
    </SurfaceCard>

    <div className="netplayModes">
      <SurfaceCard padding="md" className="netplayModeCard is-bt">
        <div className="netplayModeTop">
          <span className="netplayModeIcon" aria-hidden="true">▣</span>
          <div className="netplayModeText">
            <Text as="h3" size="title">Java 蓝牙联机</Text>
            <Text size="meta" tone="muted">每个玩家各自运行支持蓝牙对战的 Java 游戏</Text>
          </div>
          <Badge tone="accent">最多 8 人</Badge>
        </div>
        <ul className="netplayModeFacts">
          <li>房间名 + 可选密码，创建后把房间信息发给朋友</li>
          <li>进入游戏后，游戏里的「联机」会自动带入本次房间</li>
          <li>支持自动 / P2P / TURN 连接方式</li>
        </ul>
        <div className="netplayModeActions">
          <Button size="small" color="primary" onClick={() => chooseMode('create')}>创建房间</Button>
          <Button size="small" fill="outline" onClick={() => chooseMode('join')}>加入房间</Button>
        </div>
      </SurfaceCard>

      <SurfaceCard padding="md" className="netplayModeCard is-stream">
        <div className="netplayModeTop">
          <span className="netplayModeIcon" aria-hidden="true">◈</span>
          <div className="netplayModeText">
            <Text as="h3" size="title">共享控制</Text>
            <Text size="meta" tone="muted">房主运行 Flash 或经典主机游戏，客人看画面并按键操作</Text>
          </div>
          <Badge tone="info">房主 + 3 人</Badge>
        </div>
        <ul className="netplayModeFacts">
          <li>房主进入游戏后点「共享」，生成六位房间号与邀请链接</li>
          <li>客人在自己的键盘上按键，直接控制房主的游戏</li>
          <li>优先 WebRTC 画面，连不上时自动改用 WS 中继</li>
        </ul>
        <div className="netplayModeActions">
          <Button size="small" color="primary" onClick={() => onOpenFlashGames?.()}>主持 Flash 游戏</Button>
          <Button size="small" fill="outline" onClick={() => onOpenClassicGames?.()}>主持经典主机</Button>
        </div>
      </SurfaceCard>
    </div>

    <SurfaceCard padding="md" className="netplayMatchCard">
      <div className="netplayRoomsHead">
        <div className="netplayRoomsTitle">
          <Text as="h3" size="title">快速匹配</Text>
          <Text size="meta" tone="muted">按模式和关键词从公开房间里挑最合适的；选 Java 蓝牙而没有可加入的房间时，会直接开一个公开房间等人匹配。</Text>
        </div>
        <Badge tone={lobbyStatus === 'live' ? 'success' : 'warning'}>{lobbyStatus === 'live' ? '实时匹配' : '等待大厅连接'}</Badge>
      </div>
      <div className="netplayMatchControls">
        <div className="netplayMatchField">
          <Text size="meta" tone="muted">想玩的模式</Text>
          <div className="settingsChips" role="group" aria-label="匹配模式">
            {LOBBY_FILTERS.map((id) => <Chip key={id} selected={matchMode === id} onClick={() => { setMatchMode(id); setMatchNotice(null) }}>
              {LOBBY_FILTER_LABEL[id]}
            </Chip>)}
          </div>
        </div>
        <label className="netplayField netplayMatchQuery"><Text size="meta" tone="muted">游戏 / 房间 / 玩家（可选）</Text>
          <input value={matchQuery} maxLength={40} autoComplete="off" spellCheck={false} placeholder="例如：黄金矿工、Flash、房间名"
            onChange={(event) => { setMatchQuery(event.target.value); setMatchNotice(null) }} />
        </label>
        <Button color="primary" className="netplayMatchButton" disabled={lobbyStatus !== 'live' || active} onClick={startMatch}>
          {active ? '已在房间中' : '快速匹配'}
        </Button>
      </div>
      {matchedPreview
        ? <div className="netplayMatchPreview">
          <span>最合适</span>
          <b>{matchedPreview.mode === 'bt' ? matchedPreview.id : `房间 ${matchedPreview.id}`}</b>
          <small>{lobbyRoomSubtitle(matchedPreview)} · {matchedPreview.count}/{matchedPreview.max} 人 · 还差 {matchedPreview.max - matchedPreview.count} 人</small>
        </div>
        : lobbyStatus === 'live'
          ? <div className="netplayMatchPreview is-empty"><span>当前没有符合条件的公开房间</span><small>创建公开 Java 房间或主持一个共享游戏后，其他玩家就能匹配进来。</small></div>
          : null}
      {matchNotice && <div className={`netplayMatchNotice is-${matchNotice.tone}`} role="status">
        <span>{matchNotice.text}</span>
        {matchNotice.tone === 'empty' && <div className="netplayModeActions">
          <Button size="small" color="primary" onClick={createMatchRoom}>创建公开 Java 房间</Button>
          <Button size="small" fill="outline" onClick={() => onOpenFlashGames?.()}>主持共享游戏</Button>
        </div>}
      </div>}
    </SurfaceCard>

    <SurfaceCard padding="md" className="netplayRoomsCard">
      <div className="netplayRoomsHead">
        <div className="netplayRoomsTitle">
          <Text as="h3" size="title">公开房间</Text>
          <Text size="meta" tone="muted">只列出无密码且仍有空位的房间；带密码、满员和附近房间不会出现在这里。当前显示 {visibleRooms.length}/{rooms.length} 个。</Text>
        </div>
        <div className="netplayFilter" role="group" aria-label="房间类型">
          {LOBBY_FILTERS.map((id) => <Chip key={id} selected={filter === id} onClick={() => setFilter(id)}>
            {LOBBY_FILTER_LABEL[id]} {id === 'all' ? stats.rooms : id === 'bt' ? stats.bt : stats.stream}
          </Chip>)}
        </div>
      </div>
      <div className="netplayListTools">
        <label className="netplayField netplayRoomSearch"><Text size="meta" tone="muted">搜索公开房间</Text>
          <input value={search} maxLength={40} autoComplete="off" spellCheck={false} placeholder="房间名、游戏或玩家"
            onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className="netplaySort" role="group" aria-label="房间排序">
          <Text size="meta" tone="muted">排序</Text>
          <div className="settingsChips">
            {LOBBY_SORTS.map((id) => <Chip key={id} selected={sort === id} onClick={() => setSort(id)}>{LOBBY_SORT_LABEL[id]}</Chip>)}
          </div>
        </div>
      </div>

      {lobbyStatus === 'connecting' && rooms.length === 0 && <StateView state="loading" title="正在获取公开房间" description="连接联机大厅中…" />}
      {lobbyStatus !== 'live' && lobbyStatus !== 'connecting' && <div className="netplayOffline" role="alert">
        <span>大厅连接断开，正在重连。已有房间数据可能不是最新的。</span>
        <Button size="small" fill="outline" onClick={() => setLobbyRetry((value) => value + 1)}>立即重连</Button>
      </div>}
      {lobbyStatus === 'live' && rooms.length === 0 && <div className="netplayEmpty">
        <span className="netplayEmptyMark" aria-hidden="true">◎</span>
        <b>现在还没有公开房间</b>
        <p>创建一个 Java 房间，或者在 Flash / 经典主机游戏里点「共享」开一个共享房间。</p>
        <div className="netplayModeActions">
          <Button size="small" color="primary" onClick={() => chooseMode('create')}>创建 Java 房间</Button>
          <Button size="small" fill="outline" onClick={() => onOpenFlashGames?.()}>主持共享游戏</Button>
        </div>
      </div>}
      {visibleRooms.length > 0 && <div className="netplayRoomGrid">
        {visibleRooms.map((item) => <RoomCard key={item.key} room={item} onJoin={joinLobbyRoom} />)}
      </div>}
      {lobbyStatus === 'live' && rooms.length > 0 && visibleRooms.length === 0 && <p className="netplayEmptyNote">
        没有符合条件的房间。 <button type="button" className="netplayTextButton" onClick={clearRoomFilters}>清空筛选</button>
      </p>}
    </SurfaceCard>

    <div className="netplayMain">
      <div className="netplayColumn" ref={actionRef}>
        <SurfaceCard padding="md" className="netplayActionCard">
          <div className="netplayCardHead">
            <Text as="h3" size="title">{label}</Text>
            <Text size="meta" tone="muted">先选联机方式。进入房间后选择支持蓝牙联机的 Java 游戏，游戏里的「联机」会填入本次房间。</Text>
          </div>
          <div className="settingsChips" role="group" aria-label="联机方式">
            {NETPLAY_MODES.map((id) => <Chip key={id} selected={mode === id} disabled={active} onClick={() => chooseMode(id)}>{MODE_LABEL[id]}</Chip>)}
          </div>

          <form className="netplayForm" onSubmit={connect}>
            <fieldset disabled={active}>
              <label className="netplayField"><Text size="meta" tone="muted">游戏里的名字</Text>
                <input value={name} maxLength={16} autoComplete="nickname" spellCheck={false} onChange={(event) => setName(event.target.value)} />
              </label>
              {mode !== 'near' && <>
                <label className="netplayField"><Text size="meta" tone="muted">房间名称</Text>
                  <input value={room} maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => (mode === 'create' ? setCreateRoom(event.target.value) : setJoinRoom(event.target.value))} />
                </label>
                <label className="netplayField"><Text size="meta" tone="muted">房间密码（可选）</Text>
                  <input value={pass} type="password" maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => (mode === 'create' ? setCreatePass(event.target.value) : setJoinPass(event.target.value))} />
                </label>
              </>}
              {mode === 'create' && <div className="settingsChips" role="group" aria-label="连接方式">
                {NETPLAY_NETS.map((id) => <Chip key={id} selected={net === id} onClick={() => setNet(id)}>{id === 'auto' ? '自动' : id.toUpperCase()}</Chip>)}
              </div>}
            </fieldset>
            <div className="settingsChips netplayActions">
              <Button type="submit" color="primary" loading={status === 'connecting'} disabled={active}>
                <Text as="span" weight={700}>{status === 'error' ? '重试连接' : status === 'ready' ? '已连接' : label}</Text>
              </Button>
              {active && <Button fill="outline" onClick={close}>{status === 'connecting' ? '取消' : '离开房间'}</Button>}
              {status === 'ready' && <Button color="primary" onClick={selectGame}>选择 Java 游戏</Button>}
              {status === 'ready' && mode === 'create' && <Button fill="outline" onClick={copyRoom}><Text as="span">复制房间信息</Text></Button>}
            </div>
          </form>

          {error && <StateView state="error" title="联机失败" description={error} />}
          {notice && <Text className="saveCenterNotice" role="status" tone="accent">{notice}</Text>}
        </SurfaceCard>

        {status === 'ready' && <SurfaceCard padding="md" className="netplayReadyCard">
          <div className="netplayReadyHead">
            <div>
              <Text as="h3" size="title">{mode === 'near' ? '附近玩家' : `房间 ${room}`}</Text>
              <Text size="meta" tone="muted">
                {mode === 'near' ? '同一网络内的玩家' : pass ? '有房间密码' : '无房间密码'} · {peers.count} / 8 人
              </Text>
            </div>
            <Badge tone="success">已入座</Badge>
          </div>
          <div className="netplaySeatGrid" aria-label="房间座位">
            {seatSlots.map((seat, index) => seat
              ? <div key={seat.addr} className={`netplaySeat${seat.me ? ' isMe' : ''}`}>
                <span className="netplaySeatAvatar" aria-hidden="true">{personInitial(seat.name)}</span>
                <span className="netplaySeatText"><b>{seat.name}</b><small>{seat.me ? '我' : seat.addr.slice(-4)}</small></span>
              </div>
              : <div key={`empty-${index}`} className="netplaySeat isEmpty" aria-label="空位">
                <span className="netplaySeatAvatar" aria-hidden="true">+</span>
                <span className="netplaySeatText"><b>空位</b><small>{index + 1}</small></span>
              </div>)}
          </div>
          <div className="netplayReadyMeta">
            <span>我的地址：<code>{addr || '—'}</code></span>
            <span>连接方式：{net === 'turn' ? 'TURN' : '自动'}</span>
          </div>
        </SurfaceCard>}
      </div>

      <div className="netplayColumn">
        <SurfaceCard padding="md" className="netplayShareCard">
          <div className="netplayCardHead">
            <Text as="h3" size="title">加入共享房间</Text>
            <Text size="meta" tone="muted">输入房主发来的六位房间号，进入后等待房主同意，就能在共享画面里操作。</Text>
          </div>
          <form className="netplayForm" onSubmit={submitFlash}>
            <label className="netplayField"><Text size="meta" tone="muted">六位房间号</Text>
              <input className="netplayCodeInput" value={flashInvite} maxLength={6} autoCapitalize="none" autoComplete="off" spellCheck={false}
                placeholder="例如 a7k2m9" onChange={(event) => setFlashInvite(event.target.value.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())} />
            </label>
            <div className="settingsChips netplayActions">
              <Button type="submit" color="primary">进入共享房间</Button>
            </div>
          </form>
          {flashError && <Text size="meta" tone="danger" role="alert">{flashError}</Text>}
        </SurfaceCard>

        <SurfaceCard padding="md" className="netplayGuideCard">
          <Text as="h3" size="title">怎么开局</Text>
          <ol className="netplaySteps">
            <li><b>快速匹配</b><span>选模式和关键词后点「快速匹配」，自动进入最合适的公开房间；Java 蓝牙没人时会开一个公开房间等人。</span></li>
            <li><b>Java 蓝牙</b><span>加入房间后选一个支持蓝牙联机的 Java 游戏；游戏内打开「联机」，会自动带入本次房间。</span></li>
            <li><b>Flash / 经典主机</b><span>先进入游戏，点工具栏上的「共享」；把房间号发给朋友，客人可输入房间号或在公开房间加入。</span></li>
            <li><b>私密房间</b><span>创建时设置密码或六位房间号，只把信息发给朋友即可；密码房间不会出现在公开列表。</span></li>
          </ol>
        </SurfaceCard>
      </div>
    </div>
  </div>
}
