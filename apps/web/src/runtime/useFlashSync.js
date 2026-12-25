import { useCallback, useEffect, useRef, useState } from 'react'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { markNetplayRoom } from '../netplay-local.js'
import { readProfile } from '../profile.js'
import { flashRoomDetails } from '../flash-content.js'
import { hasFrameRoomSession, takeFrameRoomSession } from '../frame-room-session.js'
import { allPeersReady } from '../netplay-frames.js'
import { createFlashSyncBuffer, FLASH_SYNC_DELAY, FLASH_SYNC_HASH_INTERVAL } from '../flash-sync-buffer.js'
import { keyOfCode } from '../keyboard/native-keys.js'

const FPS_MIN = 12
const FPS_MAX = 120
// The WS input frame carries at most 32 events (flash-sync-buffer.js and the server's playFlashEvents reject >32),
// so queueing more would silently drop a whole input tick and force a desync/resync on a fast click/touch burst.
const MAX_PENDING_EVENTS = 32
const MISSING_INPUT_TIMEOUT_MS = 1800
const RESYNC_WINDOW_MS = 30_000
const MAX_RESYNCS_PER_WINDOW = 4
const REPLAY_SLICE_MS = 8
const savedName = () => {
  try { return localStorage.getItem('feplayname') || readProfile().name || '' } catch { return readProfile().name || '' }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const clamp01 = (value) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
const typingTarget = (target) => target instanceof Element
  && Boolean(target.closest('input, textarea, select, [contenteditable="true"], .adm-popup, .runtimeSheet, .keyPickerPopup, .keypadMenu, .keypadActionSheet'))

function ruffleCanvasFor(player) {
  try { return player?.shadowRoot?.querySelector('canvas') || null } catch (_) { return null }
}

/** The SWF stage's visible rectangle inside the player canvas (Ruffle showAll + forceAlign centres 4:3 movies). */
function stageBox(player) {
  const canvas = ruffleCanvasFor(player)
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  let meta = null
  try { meta = player?.ruffle?.()?.metadata || null } catch (_) { meta = null }
  const stageWidth = Number(meta?.width) > 0 ? Number(meta.width) : rect.width
  const stageHeight = Number(meta?.height) > 0 ? Number(meta.height) : rect.height
  const scale = Math.min(rect.width / stageWidth, rect.height / stageHeight)
  const width = stageWidth * scale
  const height = stageHeight * scale
  return { left: rect.left + (rect.width - width) / 2, top: rect.top + (rect.height - height) / 2, width, height, canvasRect: rect }
}

/** Converts a stage-normalized point back to canvas-relative CSS pixels for the Ruffle sync input API. */
function stagePointToCanvas(player, x, y) {
  const box = stageBox(player)
  if (!box) return null
  return {
    x: box.left + clamp01(x) * box.width - box.canvasRect.left,
    y: box.top + clamp01(y) * box.height - box.canvasRect.top,
  }
}

/** Deterministic shared-control Flash room state: every peer runs the same SWF locally, all peers' keyboard and
 *  pointer events are merged per frame, and Ruffle is stepped one fixed frame per tick instead of streaming video. */
export function useFlashSync({ game }) {
  const [phase, setPhase] = useState('idle')
  const [room, setRoom] = useState('')
  const [role, setRole] = useState('')
  const [peers, setPeers] = useState([])
  const [requests, setRequests] = useState([])
  const [error, setError] = useState('')
  const [readyList, setReadyList] = useState([])
  const [active, setActive] = useState(() => hasFrameRoomSession(game))
  const [handedOff, setHandedOff] = useState(false)
  const [selfIdState, setSelfIdState] = useState('')
  const [epoch, setEpoch] = useState(0)

  const generation = useRef(0)
  const socket = useRef(null)
  const selfId = useRef('')
  const roleRef = useRef('')
  const peersRef = useRef([])
  const roomRef = useRef('')
  const readyListRef = useRef([])
  const activeRef = useRef(active)
  const phaseRef = useRef('idle')
  const startedRef = useRef(false)
  const startSent = useRef(false)
  const readySent = useRef(false)
  const contentRef = useRef('')
  const playerRef = useRef(null)
  const frameRateRef = useRef(24)
  const bufferRef = useRef(null)
  const nextTickRef = useRef(0)
  const pendingEventsRef = useRef([])
  const loopRef = useRef({ token: 0, running: false })
  const captureCleanupRef = useRef(null)
  const roundRef = useRef(0)
  const lastAgreedRef = useRef(-1)
  const historyRef = useRef([])
  const resyncingRef = useRef(false)
  const replayingRef = useRef(false)
  const replayTickRef = useRef(-1)
  const replayTokenRef = useRef(0)
  const resyncTimer = useRef(0)
  const hostResyncTimer = useRef(0)
  const resyncHistoryRef = useRef([])

  const setPhaseSafe = useCallback((value) => { phaseRef.current = value; setPhase(value) }, [])
  const setActiveSafe = useCallback((value) => { activeRef.current = value; setActive(value) }, [])
  const setRoleSafe = useCallback((value) => { roleRef.current = value; setRole(value) }, [])
  const setPeersSafe = useCallback((list) => { peersRef.current = list; setPeers(list) }, [])
  const setReadyListSafe = useCallback((list) => { readyListRef.current = list; setReadyList(list) }, [])
  const setRoomSafe = useCallback((value) => { roomRef.current = value; setRoom(value) }, [])

  const send = useCallback((message) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(message)); return true }
    return false
  }, [])

  const clearSyncTimers = useCallback(() => {
    clearTimeout(resyncTimer.current)
    resyncTimer.current = 0
    clearTimeout(hostResyncTimer.current)
    hostResyncTimer.current = 0
  }, [])

  const stopLoop = useCallback(() => {
    loopRef.current.running = false
    loopRef.current.token += 1
    bufferRef.current = null
    startedRef.current = false
    clearSyncTimers()
    resyncingRef.current = false
    replayingRef.current = false
    replayTokenRef.current += 1
  }, [clearSyncTimers])

  const removeCapture = useCallback(() => {
    captureCleanupRef.current?.()
    captureCleanupRef.current = null
  }, [])

  const clearRoomState = useCallback(() => {
    selfId.current = ''
    roleRef.current = ''
    roomRef.current = ''
    peersRef.current = []
    readyListRef.current = []
    startedRef.current = false
    startSent.current = false
    readySent.current = false
    bufferRef.current = null
    nextTickRef.current = 0
    pendingEventsRef.current = []
    roundRef.current = 0
    lastAgreedRef.current = -1
    replayTickRef.current = -1
    historyRef.current = []
    resyncHistoryRef.current = []
    setSelfIdState('')
    setRequests([])
    setReadyList([])
  }, [])

  const failSession = useCallback((message) => {
    generation.current += 1
    stopLoop()
    removeCapture()
    const ws = socket.current
    socket.current = null
    try { ws?.close() } catch {}
    clearRoomState()
    setPeersSafe([])
    setRoleSafe('')
    setRoomSafe('')
    setError(message || '联机遇到问题')
    setPhaseSafe('error')
    setActiveSafe(false)
    setHandedOff(false)
  }, [clearRoomState, removeCapture, setActiveSafe, setPeersSafe, setPhaseSafe, setRoleSafe, setRoomSafe, stopLoop])

  const stop = useCallback(() => {
    generation.current += 1
    stopLoop()
    removeCapture()
    const ws = socket.current
    socket.current = null
    try { ws?.close() } catch {}
    clearRoomState()
    setPeersSafe([])
    setRoleSafe('')
    setRoomSafe('')
    setError('')
    setPhaseSafe('idle')
    setActiveSafe(false)
    setHandedOff(false)
  }, [clearRoomState, removeCapture, setActiveSafe, setPeersSafe, setPhaseSafe, setRoleSafe, setRoomSafe, stopLoop])

  const maybeSendReady = useCallback(() => {
    if (!activeRef.current || readySent.current) return
    if (!selfId.current || !contentRef.current || !playerRef.current) return
    const ws = socket.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    if (!send({ t: 'ready', content: contentRef.current })) return
    readySent.current = true
    if (!startedRef.current) setPhaseSafe('ready')
  }, [send, setPhaseSafe])

  const maybeStartHost = useCallback((list) => {
    if (roleRef.current !== 'host' || startedRef.current || startSent.current) return
    const ready = Array.isArray(list) ? list : readyListRef.current
    if (!allPeersReady(peersRef.current, ready)) return
    startSent.current = true
    if (!send({ t: 'start' })) startSent.current = false
  }, [send])

  const applyEvent = useCallback((event) => {
    const player = playerRef.current
    if (!player || !event) return
    const api = player.ruffle?.()
    if (!api) return
    if (event.k === 'key') {
      const key = keyOfCode(event.c) || event.c
      api.xiaochaoKey?.(event.c, key, event.a === 'down')
      return
    }
    if (event.k === 'pointer') {
      const point = stagePointToCanvas(player, event.x, event.y)
      if (point) api.xiaochaoPointer?.(event.a, point.x, point.y, 0)
    }
  }, [])

  const presendEmpty = useCallback((buffer, startTick) => {
    for (let offset = 0; offset < buffer.delay; offset += 1) {
      const target = startTick + offset
      buffer.schedule(target, [])
      if (!send({ t: 'input', tick: target, events: [], round: roundRef.current })) {
        failSession('房间连接已断开。')
        return false
      }
    }
    return true
  }, [failSession, send])

  const beginReplay = useCallback((resumeTick, round) => {
    if (!activeRef.current) return
    const now = Date.now()
    const recent = resyncHistoryRef.current.filter((at) => now - at < RESYNC_WINDOW_MS)
    recent.push(now)
    resyncHistoryRef.current = recent
    // A repeated divergence is a deterministic-sync failure, not something to paper over in an endless reload loop.
    if (recent.length > MAX_RESYNCS_PER_WINDOW) {
      failSession('画面一直无法同步，请重新联机')
      return
    }
    clearSyncTimers()
    resyncingRef.current = true
    replayingRef.current = true
    replayTickRef.current = Number.isInteger(resumeTick) && resumeTick >= -1 ? resumeTick : -1
    replayTokenRef.current += 1
    if (Number.isInteger(round)) roundRef.current = round
    resyncTimer.current = setTimeout(() => {
      resyncTimer.current = 0
      if (resyncingRef.current) failSession('自动恢复同步超时，请重新联机')
    }, 12_000)
    loopRef.current.running = false
    loopRef.current.token += 1
    startedRef.current = false
    removeCapture()
    const startTick = replayTickRef.current + 1
    const list = peersRef.current.map((peer) => peer.id).filter(Boolean)
    const buffer = createFlashSyncBuffer({ localId: selfId.current, peers: list, delay: FLASH_SYNC_DELAY })
    buffer.reset(startTick, [])
    bufferRef.current = buffer
    nextTickRef.current = startTick
    pendingEventsRef.current = []
    setPhaseSafe('resyncing')
    // Reload a fresh deterministic SWF instance; the new player replays the agreed event history.
    setEpoch((value) => value + 1)
  }, [clearSyncTimers, failSession, removeCapture, setPhaseSafe])

  const hostResync = useCallback(() => {
    if (roleRef.current !== 'host' || !resyncingRef.current) return
    const resumeTick = lastAgreedRef.current
    const round = roundRef.current + 1
    roundRef.current = round
    send({ t: 'resync', tick: resumeTick, round })
    beginReplay(resumeTick, round)
  }, [beginReplay, send])

  const triggerDesync = useCallback((desyncTick, announce = true) => {
    if (!startedRef.current || resyncingRef.current) return
    resyncingRef.current = true
    loopRef.current.running = false
    loopRef.current.token += 1
    startedRef.current = false
    removeCapture()
    setPhaseSafe('resyncing')
    // Only a locally detected divergence is announced; a peer's desync is already paired with the host's resync.
    if (announce) send({ t: 'desync', tick: desyncTick, round: roundRef.current })
    if (roleRef.current === 'host') {
      if (!hostResyncTimer.current) {
        hostResyncTimer.current = setTimeout(() => { hostResyncTimer.current = 0; hostResync() }, 160)
      }
    } else if (!resyncTimer.current) {
      resyncTimer.current = setTimeout(() => {
        resyncTimer.current = 0
        if (resyncingRef.current) failSession('自动恢复同步超时，请重新联机')
      }, 12_000)
    }
  }, [failSession, hostResync, removeCapture, send, setPhaseSafe])

  const checkHash = useCallback((buffer, hashTick) => {
    if (!buffer) return
    const status = buffer.hashStatus(hashTick)
    if (status.status === 'agree') lastAgreedRef.current = Math.max(lastAgreedRef.current, hashTick)
    else if (status.status === 'mismatch') triggerDesync(hashTick)
  }, [triggerDesync])

  const runTicks = useCallback((token) => {
    const fps = Math.min(FPS_MAX, Math.max(FPS_MIN, Number(frameRateRef.current) || 24))
    const tickMs = 1000 / fps
    ;(async () => {
      let nextAt = performance.now()
      let waitingTick = -1
      let waitingSince = 0
      while (loopRef.current.running && loopRef.current.token === token) {
        if (resyncingRef.current) break
        const activeBuffer = bufferRef.current
        if (!activeBuffer) break
        const tick = nextTickRef.current
        const merged = activeBuffer.eventsAt(tick)
        if (!merged) {
          if (waitingTick !== tick) { waitingTick = tick; waitingSince = performance.now() }
          if (performance.now() - waitingSince > MISSING_INPUT_TIMEOUT_MS) {
            triggerDesync(tick, true)
            break
          }
          await sleep(8)
          continue
        }
        waitingTick = -1
        const orderedIds = Object.keys(merged).sort()
        for (const id of orderedIds) {
          for (const event of merged[id] || []) applyEvent(event)
        }
        const api = playerRef.current?.ruffle?.()
        if (!api || typeof api.xiaochaoStep !== 'function') { failSession('游戏核心不支持联机模式'); break }
        try { api.xiaochaoStep(1) } catch (_) { failSession('联机中断：游戏核心没有响应'); break }
        const flat = []
        for (const id of orderedIds) {
          for (const event of merged[id] || []) flat.push(event)
        }
        historyRef.current[tick] = flat
        activeBuffer.tick = tick + 1
        nextTickRef.current = tick + 1
        const outgoing = pendingEventsRef.current.splice(0, pendingEventsRef.current.length)
        const target = tick + activeBuffer.delay
        activeBuffer.schedule(target, outgoing)
        if (!send({ t: 'input', tick: target, events: outgoing, round: roundRef.current })) {
          failSession('房间连接已断开。')
          break
        }
        if ((tick + 1) % FLASH_SYNC_HASH_INTERVAL === 0) {
          const hashRound = roundRef.current
          let hash = ''
          try { hash = typeof api.xiaochaoHash === 'function' ? String(api.xiaochaoHash() || '') : '' } catch (_) { hash = '' }
          if (hash) {
            activeBuffer.recordHash(tick, selfId.current, hash, 0)
            send({ t: 'hash', tick, hash, len: 0, round: hashRound })
            checkHash(activeBuffer, tick)
            if (!loopRef.current.running || resyncingRef.current) break
          }
        }
        const now = performance.now()
        nextAt += tickMs
        if (nextAt < now - 100) nextAt = now + tickMs
        // Always yield between ticks: if a slow SWF step exceeds the tick budget, spinning without an await
        // blocks input and paint for up to 100ms at a time, which is what made rooms feel frozen.
        await sleep(Math.max(0, nextAt - performance.now()))
      }
    })()
  }, [applyEvent, checkHash, failSession, send, triggerDesync])

  const startLoop = useCallback(() => {
    const localId = selfId.current
    const peerList = peersRef.current.map((peer) => peer.id).filter(Boolean)
    if (!localId || peerList.length < 2 || !playerRef.current) {
      failSession('游戏还没有准备好，请重新创建房间')
      return
    }
    clearSyncTimers()
    resyncingRef.current = false
    replayingRef.current = false
    const buffer = createFlashSyncBuffer({ localId, peers: peerList, delay: FLASH_SYNC_DELAY })
    buffer.reset(0, [])
    bufferRef.current = buffer
    nextTickRef.current = 0
    pendingEventsRef.current = []
    historyRef.current = []
    resyncHistoryRef.current = []
    lastAgreedRef.current = -1
    roundRef.current = 0
    const token = ++loopRef.current.token
    loopRef.current.running = true
    startedRef.current = true
    setPhaseSafe('running')
    if (!presendEmpty(buffer, 0)) return
    runTicks(token)
  }, [clearSyncTimers, failSession, presendEmpty, runTicks, setPhaseSafe])

  const installCapture = useCallback((player) => {
    removeCapture()
    if (typeof window === 'undefined') return
    const queueEvent = (event) => {
      if (!startedRef.current || resyncingRef.current) return
      const pending = pendingEventsRef.current
      if (event.k === 'pointer' && event.a === 'move') {
        const index = pending.findIndex((item) => item.k === 'pointer' && item.a === 'move' && item.id === event.id)
        if (index >= 0) { pending[index] = event; return }
      }
      if (pending.length >= MAX_PENDING_EVENTS) {
        const moveIndex = pending.findIndex((item) => item.k === 'pointer' && item.a === 'move')
        if (moveIndex >= 0) pending.splice(moveIndex, 1)
        else return
      }
      pending.push(event)
    }
    const onKey = (event) => {
      if (!activeRef.current || typingTarget(event.target)) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.key === 'Escape' || event.key === 'Tab' || /^F\d{1,2}$/.test(event.key)) return
      if (!event.code) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!startedRef.current || resyncingRef.current || event.repeat) return
      queueEvent({ k: 'key', a: event.type === 'keydown' ? 'down' : 'up', c: event.code })
    }
    const inPlayer = (event) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : []
      return path.includes(player) || path.includes(ruffleCanvasFor(player))
    }
    const pointerIds = new Map()
    let nextPointerId = 1
    const onPointer = (action) => (event) => {
      if (!activeRef.current || !inPlayer(event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!startedRef.current || resyncingRef.current) return
      if (action === 'down' && event.pointerType === 'mouse' && event.button !== 0) return
      const box = stageBox(player)
      if (!box) return
      const x = clamp01((event.clientX - box.left) / box.width)
      const y = clamp01((event.clientY - box.top) / box.height)
      let id = pointerIds.get(event.pointerId)
      if (id === undefined) {
        id = nextPointerId
        nextPointerId = nextPointerId >= 60 ? 1 : nextPointerId + 1
        pointerIds.set(event.pointerId, id)
      }
      if (action === 'up' || action === 'cancel') pointerIds.delete(event.pointerId)
      queueEvent({ k: 'pointer', a: action, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000, id })
    }
    const pointerDown = onPointer('down')
    const pointerMove = onPointer('move')
    const pointerUp = onPointer('up')
    const pointerCancel = onPointer('cancel')
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('pointerdown', pointerDown, { capture: true, passive: false })
    window.addEventListener('pointermove', pointerMove, { capture: true, passive: false })
    window.addEventListener('pointerup', pointerUp, { capture: true, passive: false })
    window.addEventListener('pointercancel', pointerCancel, { capture: true, passive: false })
    captureCleanupRef.current = () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('pointerdown', pointerDown, true)
      window.removeEventListener('pointermove', pointerMove, true)
      window.removeEventListener('pointerup', pointerUp, true)
      window.removeEventListener('pointercancel', pointerCancel, true)
    }
  }, [removeCapture])

  const runReplay = useCallback(async (player) => {
    const token = replayTokenRef.current
    const resumeTick = replayTickRef.current
    const api = player?.ruffle?.()
    if (!api || typeof api.xiaochaoStep !== 'function') {
      failSession('游戏核心不支持联机模式')
      return
    }
    try {
      let sliceStart = performance.now()
      for (let tick = 0; tick <= resumeTick; tick += 1) {
        if (token !== replayTokenRef.current || !activeRef.current) return
        const events = historyRef.current[tick] || []
        for (const event of events) applyEvent(event)
        api.xiaochaoStep(1)
        // Time-slice the replay so a long recovery does not lock the page while it catches up.
        if (performance.now() - sliceStart >= REPLAY_SLICE_MS) {
          await sleep(0)
          sliceStart = performance.now()
        }
      }
      if (token !== replayTokenRef.current || !activeRef.current) return
      const startTick = resumeTick + 1
      const buffer = bufferRef.current
      if (!buffer) return
      historyRef.current.length = Math.max(0, startTick)
      nextTickRef.current = startTick
      pendingEventsRef.current = []
      clearSyncTimers()
      resyncingRef.current = false
      replayingRef.current = false
      startedRef.current = true
      setPhaseSafe('running')
      if (!presendEmpty(buffer, startTick)) return
      const loopToken = ++loopRef.current.token
      loopRef.current.running = true
      runTicks(loopToken)
    } catch (why) {
      if (token === replayTokenRef.current) failSession(`同步失败：${why?.message || '无法重放输入'}`)
    }
  }, [applyEvent, clearSyncTimers, failSession, presendEmpty, runTicks, setPhaseSafe])

  const attachPlayer = useCallback((player, frameRate = 0) => {
    if (!player) return
    playerRef.current = player
    let meta = null
    try { meta = player.ruffle?.()?.metadata || null } catch (_) { meta = null }
    const rate = Number(frameRate) || Number(meta?.frameRate) || 24
    frameRateRef.current = Math.min(FPS_MAX, Math.max(FPS_MIN, rate))
    if (activeRef.current) installCapture(player)
    if (resyncingRef.current && replayingRef.current) {
      void runReplay(player)
      return
    }
    maybeSendReady()
  }, [installCapture, maybeSendReady, runReplay])

  const detachPlayer = useCallback((player) => {
    if (playerRef.current !== player) return
    removeCapture()
    playerRef.current = null
  }, [removeCapture])

  const approve = useCallback((id) => {
    send({ t: 'approve', id })
    setRequests((list) => list.filter((item) => item.id !== id))
  }, [send])
  const reject = useCallback((id) => {
    send({ t: 'reject', id })
    setRequests((list) => list.filter((item) => item.id !== id))
  }, [send])
  const kick = useCallback((id) => { send({ t: 'kick', id }) }, [send])

  const connect = useCallback(async (mode, options = {}) => {
    const token = ++generation.current
    stopLoop()
    removeCapture()
    clearRoomState()
    setError('')
    setHandedOff(false)
    setPhaseSafe('connecting')

    const adopted = options.session && options.session.ws ? options.session : null
    let ws = null
    if (adopted) {
      ws = adopted.ws
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setError('联机连接已失效，请重新创建房间。')
        setPhaseSafe('error')
        setActiveSafe(false)
        return
      }
      ws.onmessage = null; ws.onerror = null; ws.onclose = null
      socket.current = ws
      selfId.current = adopted.selfId || ''
      setSelfIdState(selfId.current)
      setRoomSafe(adopted.room || '')
      setRoleSafe(adopted.role || 'guest')
      setPeersSafe(adopted.peers || [])
      setActiveSafe(true)
      setHandedOff(true)
      markNetplayRoom()
      setPhaseSafe('readying')
    }

    let details
    try {
      details = await flashRoomDetails(game)
    } catch (why) {
      if (generation.current === token) failSession(why?.message || '无法读取游戏文件')
      return
    }
    if (generation.current !== token) return
    contentRef.current = details.content
    const name = String(options.name || savedName() || readProfile().name || '').trim().slice(0, 24)
    if (!name) { failSession('请填写你在房间里显示的名字。'); return }
    try { localStorage.setItem('feplayname', name) } catch {}

    if (!ws) {
      try { ws = new WebSocket(flashPlayUrl({ mode, room: options.code || '', name })) } catch (_) {
        failSession('无法打开联机连接。')
        return
      }
      if (generation.current !== token) { try { ws.close() } catch {} ; return }
      socket.current = ws
    }
    const current = () => generation.current === token && socket.current === ws
    const fail = (message) => { if (current()) failSession(message) }
    let handshakeTimer = 0

    if (!adopted) {
      handshakeTimer = setTimeout(() => fail('连接超时，请检查网络后重试。'), 12_000)
      ws.onopen = () => {
        if (!current()) return
        try {
          ws.send(JSON.stringify({
            t: 'auth', pass: String(options.pass || '').slice(0, 80), gameId: game.file, gameName: game.name || '',
            sync: { content: details.content }, game: details.info,
          }))
        } catch (_) { fail('无法加入房间，请重试。') }
      }
    }
    ws.onmessage = (event) => {
      if (!current()) return
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'ready') {
        clearTimeout(handshakeTimer)
        if (message.mode !== 'frames') { fail('这个房间不支持当前加入方式'); return }
        selfId.current = message.id
        setSelfIdState(message.id)
        if (message.room) setRoomSafe(message.room)
        setRoleSafe(message.role)
        markNetplayRoom()
        if (!activeRef.current) { setActiveSafe(true); setPhaseSafe('readying') }
        else if (!readySent.current) setPhaseSafe('readying')
        maybeSendReady()
        return
      }
      if (message.type === 'wait') { clearTimeout(handshakeTimer); setPhaseSafe('waiting'); return }
      if (message.type === 'joinreq') {
        setRequests((list) => message.cancel
          ? list.filter((item) => item.id !== message.id)
          : [...list.filter((item) => item.id !== message.id), message])
        return
      }
      if (message.type === 'peers') {
        setPeersSafe(message.list)
        if (roleRef.current === 'host' && startedRef.current) {
          const present = new Set(message.list.map((peer) => peer.id))
          if (!present.has(selfId.current)) failSession('房间成员已变化')
        }
        if (roleRef.current === 'host' && !startedRef.current) maybeStartHost(readyListRef.current)
        return
      }
      if (message.type === 'sync-ready') {
        setReadyListSafe(message.list)
        maybeStartHost(message.list)
        return
      }
      if (message.type === 'sync-start') {
        if (startedRef.current) return
        if (peersRef.current.length < 2) { failSession('房间没有其他玩家，请重新创建房间'); return }
        startedRef.current = true
        startLoop()
        return
      }
      if (message.type === 'input') {
        if (!Array.isArray(message.events) || message.round !== roundRef.current) return
        bufferRef.current?.receiveInput(message.from, message.tick, message.events)
        return
      }
      if (message.type === 'hash') {
        if (resyncingRef.current || message.round !== roundRef.current) return
        const buffer = bufferRef.current
        if (!buffer) return
        buffer.recordHash(message.tick, message.from, message.hash, message.len)
        checkHash(buffer, message.tick)
        return
      }
      if (message.type === 'desync') {
        if (resyncingRef.current || message.round !== roundRef.current) return
        triggerDesync(message.tick, false)
        return
      }
      if (message.type === 'resync') {
        if (message.round !== undefined && Number(message.round) < roundRef.current) return
        beginReplay(message.tick, message.round)
        return
      }
      if (message.type === 'sync-abort') { failSession('房间成员已离开，联机已暂停'); return }
      if (message.type === 'error') { fail(message.message); return }
    }
    ws.onerror = () => fail('无法连接联机服务，请检查网络。')
    ws.onclose = () => {
      if (!current()) return
      if (phaseRef.current === 'error' || phaseRef.current === 'idle') return
      failSession('房间连接已断开。')
    }
    if (adopted) maybeSendReady()
  }, [beginReplay, checkHash, clearRoomState, failSession, game, maybeSendReady, maybeStartHost, removeCapture, setActiveSafe, setPhaseSafe, setReadyListSafe, setRoleSafe, setRoomSafe, setPeersSafe, startLoop, stopLoop, triggerDesync])

  const create = useCallback((options = {}) => connect('create', options), [connect])
  const join = useCallback((options = {}) => connect('join', options), [connect])

  // A guest approved on the room page is handed this already-open socket and game route.
  const adopted = useRef(false)
  useEffect(() => {
    if (adopted.current) return undefined
    adopted.current = true
    const session = takeFrameRoomSession(game)
    if (!session) return undefined
    void connect('join', { code: session.room, name: session.name || savedName(), session })
    return undefined
  }, [connect, game])

  useEffect(() => () => {
    generation.current += 1
    stopLoop()
    removeCapture()
    const ws = socket.current
    socket.current = null
    try { ws?.close() } catch {}
  }, [removeCapture, stopLoop])

  return {
    active, phase, room, role, peers, requests, readyList, error, selfId: selfIdState, handedOff, epoch,
    create, join, stop, approve, reject, kick, attachPlayer, detachPlayer,
  }
}
