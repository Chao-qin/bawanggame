import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { libretroContentFor } from '../libretro-content.js'
import { resolveFlashRoomGame } from '../flash-content.js'
import { saveFrameRoomSession } from '../frame-room-session.js'
import { gameFromRecord, get as getLocalRom, list as listLocalRoms, romSystemForFile } from '../localRoms.js'
import { copyText } from '../clipboard.js'
import { readProfile } from '../profile.js'
import './settings-page.css'
import './frame-room.css'

const ROOM_CODE = /^[a-z0-9]{6}$/
const savedName = () => {
  try { return localStorage.getItem('feplayname') || readProfile().name || '玩家' } catch { return readProfile().name || '玩家' }
}
const systemOf = (game) => game?.system || romSystemForFile(game?.file || '') || 'nes'

/** Resolve the room's game record on this device and compute the same content signature the in-game handshake uses.
 *  Local ROMs are matched by sha256 (so a renamed file still works); server ROMs are read from /libretro-games. */
async function resolveRoomGame(info) {
  if (!info?.file) throw new Error('缺少游戏信息，请返回联机大厅重新加入。')
  if (info.kind === 'flash') return resolveFlashRoomGame(info)
  if (info.local) {
    const { records } = await listLocalRoms()
    const record = (info.sha256 && records.find((item) => String(item.sha256 || '').toLowerCase() === info.sha256))
      || records.find((item) => item.filename === info.file)
    if (!record) throw new Error(`需要先在本机安装同一款游戏「${info.name}」，再重新加入房间。`)
    const game = gameFromRecord(record)
    return { game, content: await libretroContentFor(game, systemOf(game)) }
  }
  const system = info.system || romSystemForFile(info.file) || 'nes'
  const game = { kind: 'libretro', file: info.file, name: info.name, local: false, system, src: '' }
  return { game, content: await libretroContentFor(game, system) }
}

/** Pre-game lobby for classic-console frame sync: the host creates a room, friends join by room code, and only when
 *  the host presses start does every member open the same game with the already-open room socket. */
export function FrameRoomPage({ onPlay, onLeave }) {
  const location = useLocation()
  const query = new URLSearchParams(location.search)
  const mode = query.get('mode') === 'create' ? 'create' : 'join'
  const [phase, setPhase] = useState(mode === 'create' ? 'connecting' : 'form')
  const [error, setError] = useState('')
  const [room, setRoom] = useState(query.get('room') || '')
  const [name, setName] = useState(savedName)
  const [pass, setPass] = useState(location.state?.joinPass || '')
  const [selfId, setSelfId] = useState('')
  const [role, setRole] = useState(mode === 'create' ? 'host' : 'guest')
  const [peers, setPeers] = useState([])
  const [requests, setRequests] = useState([])
  const [gameInfo, setGameInfo] = useState(null)
  const [copyNotice, setCopyNotice] = useState('')
  const [starting, setStarting] = useState(false)
  const socketRef = useRef(null)
  const sessionRef = useRef(null)
  const timerRef = useRef(0)
  const startTimerRef = useRef(0)
  const claimedRef = useRef(false)
  const peersRef = useRef([])
  const gameInfoRef = useRef(null)
  const checkedKeyRef = useRef('')
  const autoJoinedRef = useRef(false)
  const approvedForFlashRef = useRef(false)
  const onPlayRef = useRef(onPlay)
  onPlayRef.current = onPlay

  const clearTimer = () => { clearTimeout(timerRef.current); timerRef.current = 0; clearTimeout(startTimerRef.current); startTimerRef.current = 0 }
  const closeSocket = (close = true) => {
    clearTimer()
    const ws = socketRef.current
    socketRef.current = null
    sessionRef.current = null
    if (!ws) return
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    if (close) { try { ws.close() } catch {} }
  }
  const fail = (message) => {
    if (claimedRef.current) return
    closeSocket()
    setError(message || '联机遇到问题')
    setPhase('error')
  }
  const updateGame = (info) => {
    if (!info) return
    setGameInfo(info)
    gameInfoRef.current = info
    if (sessionRef.current) sessionRef.current.gameInfo = info
  }
  const updatePeers = (list) => {
    setPeers(list)
    peersRef.current = list
    if (sessionRef.current) sessionRef.current.peers = list
  }
  const setSessionIdentity = (message) => {
    if (!sessionRef.current) return
    sessionRef.current.selfId = message.id
    sessionRef.current.role = message.role
    sessionRef.current.room = message.room
    setSelfId(message.id)
    setRole(message.role)
    setRoom(message.room)
  }

  const goPlay = async () => {
    if (claimedRef.current) return
    const session = sessionRef.current
    if (!session) { fail('房间状态已丢失，请重新创建房间'); return }
    claimedRef.current = true
    try {
      let playGame = session.game
      const info = session.gameInfo || gameInfoRef.current
      if (!playGame) {
        if (!info) throw new Error('缺少游戏信息，请重新加入房间')
        const resolved = await resolveRoomGame(info)
        playGame = resolved.game
        if (!session.content) session.content = resolved.content
      }
      session.game = playGame
      session.peers = peersRef.current
      session.claimed = true
      clearTimer()
      const ws = session.ws
      ws.onmessage = null
      ws.onerror = null
      ws.onclose = null
      saveFrameRoomSession(session)
      onPlayRef.current?.(playGame)
    } catch (why) {
      claimedRef.current = false
      fail(why?.message || '无法进入游戏')
    }
  }

  const maybeGoFlash = () => {
    if (!approvedForFlashRef.current || claimedRef.current) return
    if (!sessionRef.current?.game || peersRef.current.length < 2) return
    setPhase('launching')
    void goPlay()
  }

  const handleMessage = (message) => {
    if (message.type === 'ready') {
      setSessionIdentity(message)
      if (message.game) updateGame(message.game)
      clearTimer()
      // A Flash host is already inside the game with the room running at frame 0: as soon as the guest is approved
      // it joins the same SWF at once instead of waiting in a separate lobby for a launch button.
      if ((message.game || gameInfoRef.current)?.kind === 'flash' && message.role === 'guest') {
        approvedForFlashRef.current = true
        setPhase('launching')
        maybeGoFlash()
        return
      }
      setPhase('lobby')
      return
    }
    if (message.type === 'wait') {
      clearTimer()
      if (message.game) updateGame(message.game)
      setPhase('waiting')
      return
    }
    if (message.type === 'peers') {
      updatePeers(message.list)
      if (approvedForFlashRef.current) maybeGoFlash()
      return
    }
    if (message.type === 'joinreq') {
      if (message.cancel) { setRequests((list) => list.filter((item) => item.id !== message.id)); return }
      setRequests((list) => [...list.filter((item) => item.id !== message.id), message])
      return
    }
    if (message.type === 'launch') {
      if (phase === 'launching') return
      setPhase('launching')
      void goPlay()
      return
    }
    if (message.type === 'error') { fail(message.message); return }
  }

  const openSocket = (url, { auth, hostGame, content, displayName, initInfo }) => {
    closeSocket(false)
    clearTimer()
    claimedRef.current = false
    checkedKeyRef.current = ''
    approvedForFlashRef.current = false
    setError('')
    setCopyNotice('')
    setStarting(false)
    setRequests([])
    setSelfId('')
    let ws
    try { ws = new WebSocket(url) } catch { fail('无法打开联机连接。'); return }
    socketRef.current = ws
    const send = (payload) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)) }
    sessionRef.current = {
      ws, send, name: displayName, selfId: '', role: mode === 'create' ? 'host' : 'guest', room: query.get('room') || '',
      peers: [], gameInfo: initInfo || null, content: content || '', game: hostGame || null, claimed: false,
    }
    const current = () => socketRef.current === ws && !claimedRef.current
    ws.onopen = () => { if (current()) send(auth) }
    ws.onmessage = (event) => {
      if (!current()) return
      const message = readPlayMessage(event.data)
      if (!message) return
      handleMessage(message)
    }
    ws.onerror = () => { if (current()) fail('无法连接联机服务，请检查网络。') }
    ws.onclose = () => { if (current()) fail('房间连接已断开，请重新创建或加入。') }
    timerRef.current = setTimeout(() => { if (current()) fail('连接超时，请检查网络后重试。') }, 12_000)
    setPhase('connecting')
  }

  // Host: resolve the selected game, compute its content signature, then create the frame-sync room.
  useEffect(() => {
    if (mode !== 'create') return undefined
    let alive = true
    ;(async () => {
      try {
        const file = query.get('file') || ''
        const displayName = query.get('name') || file
        const local = query.get('local') === '1'
        if (!file) throw new Error('缺少游戏信息，请返回联机大厅重新创建房间。')
        let game
        if (local) {
          const record = await getLocalRom(file)
          game = gameFromRecord(record)
        } else {
          const system = query.get('system') || romSystemForFile(file) || 'nes'
          game = { kind: 'libretro', file, name: displayName, local: false, system, src: '' }
        }
        const system = systemOf(game)
        const content = await libretroContentFor(game, system)
        if (!alive) return
        const info = {
          kind: 'libretro', file: game.file, name: game.name || file, local: game.local === true,
          system, tab: query.get('tab') || system, sha256: content.split('|')[5] || '',
        }
        updateGame(info)
        const hostName = savedName()
        try { localStorage.setItem('feplayname', hostName) } catch {}
        openSocket(flashPlayUrl({ mode: 'create', name: hostName }), {
          auth: { t: 'auth', pass: '', gameId: game.file, gameName: game.name || file, game: info, sync: { content } },
          hostGame: game, content, displayName: hostName, initInfo: info,
        })
      } catch (why) {
        if (alive) { setError(why?.message || '无法创建房间'); setPhase('error') }
      }
    })()
    return () => { alive = false }
  }, [])

  // Closing a room page that was not launched (back button, error, leaving) releases its socket. Once the host starts,
  // the socket has been handed to the game page and must stay open.
  useEffect(() => () => {
    if (claimedRef.current) return
    clearTimer()
    const ws = socketRef.current
    socketRef.current = null
    sessionRef.current = null
    if (!ws) return
    clearTimeout(startTimerRef.current)
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    try { ws.close() } catch {}
  }, [])

  // A guest validates the room's game before the host starts: a missing local ROM or a different core/ROM version is
  // reported on the room page instead of failing after everyone has already opened the game.
  useEffect(() => {
    if (role !== 'guest' || !gameInfo?.file) return undefined
    const info = gameInfo
    const key = `${info.local ? 'l' : 's'}:${info.file}:${info.sha256 || ''}`
    if (checkedKeyRef.current === key) return undefined
    checkedKeyRef.current = key
    let alive = true
    resolveRoomGame(info).then(({ game, content }) => {
      if (!alive || !sessionRef.current) return
      const session = sessionRef.current
      if (!session.game) session.game = game
      session.content = content
      session.send({ t: 'check', content })
      if (info.kind === 'flash') maybeGoFlash()
    }).catch((why) => {
      if (!alive) return
      fail(why?.message || '无法校验同款游戏')
    })
    return () => { alive = false }
  }, [role, gameInfo])

  const joinWith = (rawCode, rawName, rawPass) => {
    const code = String(rawCode || '').trim().toLowerCase()
    const displayName = String(rawName || '').trim()
    if (!displayName) { setError('请填写你在房间里显示的名字。'); return }
    if (!ROOM_CODE.test(code)) { setError('请输入房主发来的六位房间号。'); return }
    try { localStorage.setItem('feplayname', displayName) } catch {}
    setError('')
    setRoom(code)
    setPass(rawPass)
    setRole('guest')
    openSocket(flashPlayUrl({ mode: 'join', room: code, name: displayName }), {
      auth: { t: 'auth', pass: rawPass, sync: { room: true } }, displayName,
    })
  }
  const submitJoin = (event) => {
    event.preventDefault()
    joinWith(room, name, pass)
  }

  // Joining from the lobby code sheet already validated the room and password: jump straight to the pending request.
  useEffect(() => {
    if (mode !== 'join' || query.get('auto') !== '1' || autoJoinedRef.current) return
    autoJoinedRef.current = true
    joinWith(query.get('room') || '', savedName(), location.state?.joinPass || '')
  }, [])

  const send = (payload) => sessionRef.current?.send?.(payload)
  const approve = (id) => { send({ t: 'approve', id }); setRequests((list) => list.filter((item) => item.id !== id)) }
  const reject = (id) => { send({ t: 'reject', id }); setRequests((list) => list.filter((item) => item.id !== id)) }
  const kick = (id) => send({ t: 'kick', id })
  const start = () => {
    if (role !== 'host' || peers.length < 2 || starting) return
    setStarting(true)
    send({ t: 'launch' })
    clearTimeout(startTimerRef.current)
    startTimerRef.current = setTimeout(() => setStarting(false), 5000)
  }
  const leave = () => { if (!claimedRef.current) closeSocket(); onLeave?.() }
  const errorOnly = phase === 'error'
  const inviteLink = typeof window === 'undefined' ? '' : `${window.location.href.split('#')[0]}#/frame-room?mode=join&room=${room}`
  const copyInvite = async () => {
    try {
      await copyText(`房间号 ${room}：${inviteLink}`)
      setCopyNotice('邀请链接和房间号已复制')
    } catch { setCopyNotice('复制失败，请手动把房间号发给朋友。') }
  }

  return <div className="settingsPage frameRoomPage">
    <section className="frameRoomCard frameRoomHero">
      <span className="frameRoomKicker">联机房间</span>
      <h1>{mode === 'create' ? '创建房间' : '加入房间'}</h1>
      <p>把房间号发给朋友，加入后所有人一起进入游戏。</p>
    </section>

    {phase === 'form' && <section className="frameRoomCard">
      <form className="frameRoomForm" onSubmit={submitJoin}>
        <label>你的名字<input value={name} maxLength={24} autoComplete="nickname" onChange={(event) => setName(event.target.value)} /></label>
        <label>房间号<input className="mono" value={room} maxLength={6} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="六位房间号" onChange={(event) => setRoom(event.target.value.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())} /></label>
        <label>房间密码（可选）<input value={pass} type="password" maxLength={80} autoComplete="off" onChange={(event) => setPass(event.target.value)} /></label>
        {error && <p className="frameRoomError" role="alert">{error}</p>}
        <Button type="submit" color="primary" block>加入房间</Button>
      </form>
    </section>}

    {(phase === 'connecting' || phase === 'waiting') && <section className="frameRoomCard frameRoomState">
      <strong>{phase === 'waiting' ? '等候房主同意加入…' : '正在连接房间…'}</strong>
      {gameInfo?.name && <span>游戏：{gameInfo.name}</span>}
      {phase === 'waiting' && <Button fill="outline" onClick={leave}>取消申请</Button>}
    </section>}

    {(phase === 'lobby' || phase === 'launching') && <section className="frameRoomCard">
      <div className="frameRoomCodeRow">
        <div><span>房间号</span><b>{room || '……'}</b></div>
        <Button size="small" fill="outline" onClick={copyInvite} disabled={!room}>复制邀请</Button>
      </div>
      {copyNotice && <p className="frameRoomHint" role="status">{copyNotice}</p>}
      {gameInfo?.name && <div className="frameRoomGame"><span>游戏</span><strong>{gameInfo.name}</strong><small>{gameInfo.system?.toUpperCase() || gameInfo.tab?.toUpperCase() || '游戏'}</small></div>}
      <div className="frameRoomSectionHead"><strong>房间成员</strong><small>{peers.length} / 4 人</small></div>
      <div className="frameRoomPeers">
        {peers.map((peer) => <div key={peer.id} className={`frameRoomPeer${peer.id === selfId ? ' isMe' : ''}`}>
          <span className="frameRoomAvatar" aria-hidden="true">{[...String(peer.name || '玩')][0].toUpperCase()}</span>
          <span className="frameRoomPeerText"><b>{peer.name}{peer.id === selfId ? '（我）' : ''}</b><small>{peer.role === 'host' ? '房主' : '客人'}</small></span>
          {role === 'host' && peer.role === 'guest' && <button type="button" className="frameRoomKick" onClick={() => kick(peer.id)}>移出</button>}
        </div>)}
      </div>
      {role === 'host' && requests.length > 0 && <div className="frameRoomRequests">
        <div className="frameRoomSectionHead"><strong>加入申请</strong><small>{requests.length} 人</small></div>
        {requests.map((request) => <div key={request.id} className="frameRoomRequest">
          <span>{request.name} 请求加入</span>
          <span><Button size="mini" color="primary" onClick={() => approve(request.id)}>同意</Button><Button size="mini" fill="outline" onClick={() => reject(request.id)}>拒绝</Button></span>
        </div>)}
      </div>}
      {phase === 'launching'
        ? <p className="frameRoomHint" role="status">正在进入游戏…</p>
        : role === 'host'
          ? <Button color="primary" block disabled={starting || peers.length < 2} onClick={start}>{starting ? '正在开始…' : peers.length < 2 ? '等待朋友加入后开始' : '开始游戏'}</Button>
          : <p className="frameRoomHint" role="status">已加入房间，等待房主开始游戏…</p>}
      {error && <p className="frameRoomError" role="alert">{error}</p>}
      <div className="frameRoomActions"><Button fill="outline" onClick={leave} disabled={phase === 'launching'}>离开房间</Button></div>
    </section>}

    {errorOnly && <section className="frameRoomCard frameRoomState">
      <strong>房间遇到问题</strong>
      <p className="frameRoomError" role="alert">{error}</p>
      <Button fill="outline" onClick={onLeave}>返回联机大厅</Button>
    </section>}
  </div>
}
