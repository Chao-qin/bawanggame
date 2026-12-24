import { useCallback, useEffect, useRef, useState } from 'react'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { markNetplayRoom } from '../netplay-local.js'
import { readProfile } from '../profile.js'
import { libretroContentFor } from '../libretro-content.js'
import { hasFrameRoomSession, takeFrameRoomSession } from '../frame-room-session.js'
import { readLibretroMessage } from '../libretro.js'
import {
  allPeersReady, createSyncBuffer, FRAME_SYNC_TICK_MS, HASH_INTERVAL, INPUT_DELAY_FRAMES, portMasks,
} from '../netplay-frames.js'

const savedName = () => {
  try { return localStorage.getItem('feplayname') || readProfile().name || '' } catch { return readProfile().name || '' }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** Host/guest client for deterministic frame-sync rooms on /__play. It drives the same-origin runner frame one core
 *  frame at a time, exchanges only input frames and state hashes, and on divergence reloads the same fresh core on every
 *  peer and replays the agreed input history from the last matching hash tick. Streaming media and guest key injection
 *  are not used in this mode. */
export function useFrameSync({ game, system, frameRef, runnerReady }) {
  const [phase, setPhase] = useState('idle')
  const [room, setRoom] = useState('')
  const [role, setRole] = useState('')
  const [peers, setPeers] = useState([])
  const [requests, setRequests] = useState([])
  const [error, setError] = useState('')
  const [readyList, setReadyList] = useState([])
  const [active, setActive] = useState(() => hasFrameRoomSession(game))
  const [tick, setTick] = useState(0)
  const [epoch, setEpoch] = useState(0)
  const [selfIdState, setSelfIdState] = useState('')
  const [handedOff, setHandedOff] = useState(false)

  const generation = useRef(0)
  const socket = useRef(null)
  const selfId = useRef('')
  const roleRef = useRef('')
  const peersRef = useRef([])
  const roomRef = useRef('')
  const startedRef = useRef(false)
  const startSent = useRef(false)
  const readySent = useRef(false)
  const readyListRef = useRef([])
  const stableTicksRef = useRef(0)
  const activeRef = useRef(false)
  const phaseRef = useRef('idle')
  const heldMask = useRef(0)
  const bufferRef = useRef(null)
  const nextTickRef = useRef(0)
  const lastSteppedRef = useRef(-1)
  const resyncingRef = useRef(false)
  const loopRef = useRef({ token: 0, running: false })
  const pendingRunner = useRef(new Map())
  const runnerSeq = useRef(0)
  const resyncTimer = useRef(0)
  const hostResyncTimer = useRef(0)
  const stepInflight = useRef(null)
  const historyRef = useRef([])
  const lastAgreedRef = useRef(-1)
  const replayTickRef = useRef(-1)
  const roundRef = useRef(0)
  const replayingRef = useRef(false)
  const replayArmedRef = useRef(false)
  const replayTokenRef = useRef(0)
  const contentRef = useRef('')
  const frameRefLive = useRef(frameRef)
  frameRefLive.current = frameRef

  const setPhaseSafe = useCallback((value) => { phaseRef.current = value; setPhase(value) }, [])
  const setActiveSafe = useCallback((value) => { activeRef.current = value; setActive(value) }, [])
  const setPeersSafe = useCallback((list) => { peersRef.current = list; setPeers(list) }, [])
  const setReadyListSafe = useCallback((list) => { readyListRef.current = list; setReadyList(list) }, [])
  const setRoleSafe = useCallback((value) => { roleRef.current = value; setRole(value) }, [])
  const setRoomSafe = useCallback((value) => { roomRef.current = value; setRoom(value) }, [])

  const postRunner = useCallback((type, payload = {}) => {
    const win = frameRefLive.current?.current?.contentWindow
    if (!win) return false
    win.postMessage({ source: 'xiaochao-app', type, ...payload }, '*')
    return true
  }, [])

  const requestRunner = useCallback((type, payload = {}, timeout = 12_000) => {
    const id = `r${++runnerSeq.current}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRunner.current.delete(id)
        reject(new Error('游戏核心没有响应'))
      }, timeout)
      pendingRunner.current.set(id, { resolve, reject, timer })
      if (!postRunner(type, { ...payload, id })) {
        clearTimeout(timer)
        pendingRunner.current.delete(id)
        reject(new Error('游戏画面还没有准备好'))
      }
    })
  }, [postRunner])

  const failWatchers = useCallback(() => {
    for (const entry of pendingRunner.current.values()) {
      clearTimeout(entry.timer)
      entry.reject(new Error('联机已结束'))
    }
    pendingRunner.current.clear()
  }, [])

  const stopLoop = useCallback(() => {
    loopRef.current.running = false
    loopRef.current.token += 1
    clearTimeout(resyncTimer.current)
    clearTimeout(hostResyncTimer.current)
    resyncTimer.current = 0
    hostResyncTimer.current = 0
    resyncingRef.current = false
  }, [])

  const send = useCallback((message) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(message)); return true }
    return false
  }, [])

  const cancelRunnerRequests = useCallback(() => {
    for (const entry of pendingRunner.current.values()) {
      clearTimeout(entry.timer)
      entry.reject(new Error('核心已重置'))
    }
    pendingRunner.current.clear()
  }, [])

  const clearRoomState = useCallback(() => {
    heldMask.current = 0
    setSelfIdState('')
    startedRef.current = false
    startSent.current = false
    readySent.current = false
    selfId.current = ''
    nextTickRef.current = 0
    lastSteppedRef.current = -1
    lastAgreedRef.current = -1
    historyRef.current = []
    replayingRef.current = false
    replayArmedRef.current = false
    replayTokenRef.current += 1
    roundRef.current = 0
    bufferRef.current = null
    stableTicksRef.current = 0
    readyListRef.current = []
    setRequests([])
    setReadyList([])
    setTick(0)
  }, [])


  // Save battery RAM and the quick state from the same-origin runner before a sync session tears its frame down.
  // The functions live on the runner window; calling them is synchronous and does not step the deterministic core.
  const flushRunnerSave = useCallback(() => {
    if (resyncingRef.current) return
    try {
      const win = frameRefLive.current?.current?.contentWindow
      win?.sendSave?.()
      win?.sendState?.()
    } catch { /* the frame may already be gone */ }
  }, [])

  const stop = useCallback(() => {
    flushRunnerSave()
    generation.current += 1
    stopLoop()
    failWatchers()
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
  }, [clearRoomState, failWatchers, flushRunnerSave, setActiveSafe, setPeersSafe, setPhaseSafe, setRoleSafe, setRoomSafe, stopLoop])

  const failSession = useCallback((message) => {
    flushRunnerSave()
    stopLoop()
    cancelRunnerRequests()
    clearRoomState()
    const ws = socket.current
    socket.current = null
    try { ws?.close() } catch {}
    setPeersSafe([])
    setRoleSafe('')
    setRoomSafe('')
    setError(message)
    setPhaseSafe('error')
    setActiveSafe(false)
  }, [cancelRunnerRequests, clearRoomState, flushRunnerSave, setActiveSafe, setPeersSafe, setPhaseSafe, setRoleSafe, setRoomSafe, stopLoop])

  const presend = useCallback((buffer, startTick, mask) => {
    for (let offset = 0; offset < buffer.delay; offset += 1) {
      const target = startTick + offset
      buffer.schedule(target, mask)
      send({ t: 'input', tick: target, mask, round: roundRef.current })
    }
  }, [send])

  const beginReplay = useCallback((resumeTick, round) => {
    if (!activeRef.current) return
    clearTimeout(resyncTimer.current)
    clearTimeout(hostResyncTimer.current)
    resyncTimer.current = 0
    hostResyncTimer.current = 0
    resyncingRef.current = true
    stableTicksRef.current = 0
    resyncTimer.current = setTimeout(() => {
      resyncTimer.current = 0
      if (resyncingRef.current) failSession('重同步超时，请重新联机')
    }, 20_000)
    replayTickRef.current = resumeTick
    replayingRef.current = true
    replayArmedRef.current = false
    replayTokenRef.current += 1
    if (Number.isInteger(round)) roundRef.current = round
    // Prepare the post-resync input window before the async reload: the peer that finishes replay first may already
    // send inputs for tick+1.. while this side is still loading, and those must be kept.
    const startTick = resumeTick + 1
    const mask = heldMask.current
    const list = peersRef.current.map((peer) => peer.id).filter(Boolean)
    const buffer = createSyncBuffer({ localId: selfId.current, peers: list, delay: INPUT_DELAY_FRAMES })
    buffer.reset(startTick, mask)
    bufferRef.current = buffer
    nextTickRef.current = startTick
    cancelRunnerRequests()
    // The outgoing core may be diverged; its pagehide must not overwrite the local save with a bad snapshot.
    try {
      const win = frameRefLive.current?.current?.contentWindow
      if (win) win.__XIAOCHAO_SYNC_SAVE_ALLOWED__ = false
    } catch { /* the frame may already be gone */ }
    setPhaseSafe('resyncing')
    setEpoch((value) => value + 1)
  }, [cancelRunnerRequests, failSession, setPhaseSafe])

  const hostResync = useCallback(async () => {
    if (roleRef.current !== 'host' || !resyncingRef.current) return
    if (stepInflight.current) await stepInflight.current.catch(() => {})
    if (roleRef.current !== 'host' || !resyncingRef.current) return
    const resumeTick = lastAgreedRef.current
    const round = roundRef.current + 1
    roundRef.current = round
    send({ t: 'resync', tick: resumeTick, round })
    beginReplay(resumeTick, round)
  }, [beginReplay, send])

  const triggerDesync = useCallback((desyncTick, announce = true) => {
    if (!startedRef.current) return
    const wasResyncing = resyncingRef.current
    resyncingRef.current = true
    // Stop the still-diverged core from writing its snapshot before resync reloads the frame.
    try {
      const win = frameRefLive.current?.current?.contentWindow
      if (win) win.__XIAOCHAO_SYNC_SAVE_ALLOWED__ = false
    } catch { /* the frame may already be gone */ }
    setPhaseSafe('resyncing')
    // Only a locally detected divergence is announced; a peer's desync is already paired with the host's resync.
    if (announce && !wasResyncing) send({ t: 'desync', tick: desyncTick, round: roundRef.current })
    if (roleRef.current === 'host') {
      if (!hostResyncTimer.current) {
        hostResyncTimer.current = setTimeout(() => { hostResyncTimer.current = 0; void hostResync() }, 160)
      }
    } else if (!resyncTimer.current) {
      resyncTimer.current = setTimeout(() => {
        resyncTimer.current = 0
        if (resyncingRef.current) failSession('同步超时，请重新联机')
      }, 12_000)
    }
  }, [failSession, hostResync, send, setPhaseSafe])

  const checkHash = useCallback((buffer, hashTick) => {
    if (!buffer) return
    const status = buffer.hashStatus(hashTick)
    if (status.status === 'agree') lastAgreedRef.current = Math.max(lastAgreedRef.current, hashTick)
    else if (status.status === 'mismatch') triggerDesync(hashTick)
  }, [triggerDesync])

  const runReplay = useCallback(async () => {
    const token = replayTokenRef.current
    const resumeTick = replayTickRef.current
    const frames = historyRef.current.slice(0, Math.max(0, resumeTick + 1))
    try {
      const CHUNK = 600
      for (let start = 0; start < frames.length; start += CHUNK) {
        const masks = frames.slice(start, start + CHUNK)
        const result = await requestRunner('sync-replay', { masks }, 60_000)
        if (token !== replayTokenRef.current) return
        if (!result || result.count !== masks.length) throw new Error('重放输入失败')
      }
      if (token !== replayTokenRef.current) return
      const startTick = resumeTick + 1
      const mask = heldMask.current
      const buffer = bufferRef.current
      if (buffer) presend(buffer, startTick, mask)
      lastSteppedRef.current = resumeTick
      historyRef.current.length = Math.max(0, startTick)
      stableTicksRef.current = 0
      clearTimeout(resyncTimer.current)
      resyncTimer.current = 0
      replayingRef.current = false
      resyncingRef.current = false
      setTick(startTick)
      setPhaseSafe('running')
    } catch (why) {
      if (token === replayTokenRef.current) failSession(`同步失败：${why?.message || '无法重放输入'}`)
    }
  }, [failSession, presend, requestRunner, setPhaseSafe])

  const startLoop = useCallback(() => {
    if (loopRef.current.running) return
    const list = peersRef.current.map((peer) => peer.id).filter(Boolean)
    const hostId = peersRef.current.find((peer) => peer.role === 'host')?.id || selfId.current
    const buffer = createSyncBuffer({ localId: selfId.current, peers: list, delay: INPUT_DELAY_FRAMES })
    bufferRef.current = buffer
    const mask = heldMask.current
    buffer.reset(0, mask)
    presend(buffer, 0, mask)
    nextTickRef.current = 0
    lastSteppedRef.current = -1
    lastAgreedRef.current = -1
    historyRef.current = []
    replayingRef.current = false
    replayArmedRef.current = false
    resyncingRef.current = false
    stableTicksRef.current = 0
    const token = ++loopRef.current.token
    loopRef.current.running = true
    setPhaseSafe('running')
    ;(async () => {
      let nextAt = performance.now()
      while (loopRef.current.running && loopRef.current.token === token) {
        if (resyncingRef.current) { await sleep(10); continue }
        const currentTick = nextTickRef.current
        const activeBuffer = bufferRef.current
        const masks = activeBuffer?.masksAt(currentTick)
        if (!masks) { await sleep(2); continue }
        const inputs = portMasks(system, hostId, masks)
        const request = requestRunner('sync-step', { inputs, tick: currentTick }).then((ack) => {
          if (!ack?.ok) throw new Error('游戏核心未能推进一帧')
          return ack
        })
        stepInflight.current = request
        try {
          await request
        } catch (why) {
          if (loopRef.current.token !== token) break
          if (resyncingRef.current) continue
          failSession(`联机中断：${why?.message || '游戏未能继续运行'}`)
          break
        } finally {
          if (stepInflight.current === request) stepInflight.current = null
        }
        if (loopRef.current.token !== token) break
        if (resyncingRef.current) continue
        historyRef.current[currentTick] = inputs
        lastSteppedRef.current = currentTick
        nextTickRef.current = currentTick + 1
        const bufferNow = bufferRef.current
        if (!bufferNow) continue
        bufferNow.tick = currentTick + 1
        const delayTick = currentTick + bufferNow.delay
        const currentMask = heldMask.current
        bufferNow.schedule(delayTick, currentMask)
        send({ t: 'input', tick: delayTick, mask: currentMask, round: roundRef.current })
        if ((currentTick + 1) % HASH_INTERVAL === 0) {
          const hashTick = currentTick
          const hashRound = roundRef.current
          setTick(hashTick + 1)
          const tokenAtHash = token
          requestRunner('sync-hash', { tick: hashTick }).then((result) => {
            if (loopRef.current.token !== tokenAtHash || hashRound !== roundRef.current || resyncingRef.current) return
            if (!result?.hash) throw new Error('核心没有返回状态校验值')
            const bufferAtHash = bufferRef.current
            bufferAtHash?.recordHash(hashTick, selfId.current, result.hash, result.length)
            send({ t: 'hash', tick: hashTick, hash: result.hash, len: result.length, round: hashRound })
            checkHash(bufferAtHash, hashTick)
          }).catch((why) => {
            if (loopRef.current.token !== tokenAtHash || hashRound !== roundRef.current || resyncingRef.current) return
            failSession(`状态校验失败：${why?.message || '核心错误'}`)
          })
        }
        stableTicksRef.current += 1
        if (stableTicksRef.current === HASH_INTERVAL) {
          try {
            const win = frameRefLive.current?.current?.contentWindow
            if (win) win.__XIAOCHAO_SYNC_SAVE_ALLOWED__ = true
          } catch { /* the frame may already be gone */ }
        }
        const now = performance.now()
        nextAt += FRAME_SYNC_TICK_MS
        if (nextAt < now - 100) nextAt = now
        if (nextAt > now) await sleep(nextAt - now)
      }
    })()
  }, [checkHash, failSession, presend, requestRunner, send, setPhaseSafe, system])

  const maybeStartHost = useCallback((list) => {
    if (roleRef.current !== 'host' || startedRef.current || startSent.current) return
    if (allPeersReady(peersRef.current, list)) {
      startSent.current = true
      send({ t: 'start' })
    }
  }, [send])

  const connect = useCallback(async (mode, options = {}) => {
    const token = ++generation.current
    const adopted = options.session || null
    stopLoop()
    failWatchers()
    const old = socket.current
    socket.current = null
    if (old && old !== adopted?.ws) { try { old.close() } catch {} }
    clearRoomState()
    setError('')
    setPeersSafe([])
    setRoleSafe('')
    setRoomSafe('')
    setReadyListSafe([])
    if (!adopted) setActiveSafe(false)
    setPhaseSafe('connecting')

    let ws = null
    if (adopted) {
      ws = adopted.ws
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setError('联机连接已失效，请重新创建房间。')
        setActiveSafe(false)
        setPhaseSafe('error')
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
    } else {
      setHandedOff(false)
    }

    const failAndStop = (message) => {
      if (adopted) failSession(message)
      else { setError(message); setPhaseSafe('error') }
    }
    let content = ''
    try {
      content = await libretroContentFor(game, system)
      if (!content) throw new Error('无法生成游戏内容校验，暂时不能联机')
    } catch (why) {
      if (generation.current !== token) return
      failAndStop(why?.message || '无法读取游戏文件')
      return
    }
    if (generation.current !== token) return
    const name = String(options.name || savedName() || readProfile().name || '').trim().slice(0, 24)
    if (!name) { failAndStop('请填写你在房间里显示的名字。'); return }
    try { localStorage.setItem('feplayname', name) } catch {}
    if (!ws) {
      try {
        ws = new WebSocket(flashPlayUrl({ mode, room: options.code || '', name }))
      } catch {
        failAndStop('无法打开联机连接。'); return
      }
      if (generation.current !== token) { try { ws.close() } catch {} ; return }
    }
    socket.current = ws
    contentRef.current = content
    const current = () => generation.current === token && socket.current === ws
    const fail = (message) => {
      if (!current()) return
      failSession(message)
    }
    const connectTimer = adopted ? 0 : setTimeout(() => fail('连接超时，请检查网络后重试。'), 12_000)
    if (!adopted) {
      ws.onopen = () => {
        if (!current()) return
        ws.send(JSON.stringify({ t: 'auth', pass: String(options.pass || '').slice(0, 80), gameId: game.file, gameName: game.name || '', sync: { content }, game: { kind: 'libretro', file: game.file, name: game.name || game.file, local: game.local === true, system: system || '', tab: system || 'nes' } }))
      }
    }
    ws.onmessage = (event) => {
      if (!current()) return
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'ready') {
        clearTimeout(connectTimer)
        if (message.mode !== 'frames') { fail('这个房间不支持当前加入方式'); return }
        selfId.current = message.id
        setSelfIdState(message.id)
        setRoomSafe(message.room)
        setRoleSafe(message.role)
        markNetplayRoom()
        setActiveSafe(true)
        setPhaseSafe('readying')
        return
      }
      if (message.type === 'wait') { clearTimeout(connectTimer); setPhaseSafe('waiting'); return }
      if (message.type === 'joinreq') { setRequests((list) => [...list.filter((item) => item.id !== message.id), message]); return }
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
        if (peersRef.current.length < 2) { fail('房间没有其他玩家，请重新创建房间'); return }
        startedRef.current = true
        startLoop()
        return
      }
      if (message.type === 'input') {
        if (message.round === roundRef.current) bufferRef.current?.receiveInput(message.from, message.tick, message.mask)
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
        clearTimeout(resyncTimer.current)
        resyncTimer.current = 0
        beginReplay(message.tick, message.round)
        return
      }
      if (message.type === 'sync-abort') {
        failSession('房间成员已离开，联机已暂停')
        return
      }
      if (message.type === 'error') { fail(message.message); return }
    }
    ws.onerror = () => fail('无法连接联机服务，请检查网络。')
    ws.onclose = () => {
      if (!current()) return
      if (phaseRef.current === 'error' || phaseRef.current === 'idle') return
      fail('房间连接已断开。')
    }
    if (adopted) setPhaseSafe('readying')
  }, [beginReplay, checkHash, clearRoomState, failSession, failWatchers, maybeStartHost, setActiveSafe, setPeersSafe, setPhaseSafe, setRoleSafe, setRoomSafe, startLoop, stopLoop, system, triggerDesync])

  const create = useCallback((options = {}) => connect('create', options), [connect])
  const join = useCallback((options = {}) => connect('join', options), [connect])

  // A frame-sync room page hands over its open socket when the host starts the game. The player keeps that socket alive
  // and only computes / validates the content signature once the same ROM is open here.
  useEffect(() => {
    // Local ROMs know their system only after IndexedDB resolves; wait for it so the signature uses the same core.
    if (!system) return
    const session = takeFrameRoomSession(game)
    if (!session) return
    void connect('join', { code: session.room, name: session.name || savedName(), session })
  }, [system])

  // Runner -> hook responses (stepped / hash / replay / error).
  useEffect(() => {
    const receive = (event) => {
      if (event.source !== frameRefLive.current?.current?.contentWindow) return
      const message = readLibretroMessage(event.data)
      if (!message || message.type !== 'sync' || !message.payload) return
      const payload = message.payload
      const entry = payload.id ? pendingRunner.current.get(payload.id) : null
      if (!entry) return
      pendingRunner.current.delete(payload.id)
      clearTimeout(entry.timer)
      if (payload.kind === 'error') entry.reject(new Error(payload.message || '核心错误'))
      else entry.resolve(payload)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])

  // The runner starts on a fresh boot in manual-loop mode. When it reports ready, tell the room this peer is loaded
  // and paused at tick 0; the host starts everyone once all current peers are ready. During divergence recovery the
  // same fresh boot is armed for deterministic input replay instead of a second ready message.
  useEffect(() => {
    if (!runnerReady) { replayArmedRef.current = true; return }
    if (!active || !replayingRef.current || !replayArmedRef.current) return
    replayArmedRef.current = false
    void runReplay()
  }, [active, epoch, runnerReady, runReplay])

  useEffect(() => {
    if (!active || !runnerReady || !contentRef.current || replayingRef.current || readySent.current) return
    readySent.current = true
    send({ t: 'ready', content: contentRef.current })
    setPhaseSafe('ready')
  }, [active, epoch, phase, runnerReady, send, setPhaseSafe])

  useEffect(() => () => {
    generation.current += 1
    stopLoop()
    failWatchers()
    const ws = socket.current
    socket.current = null
    try { ws?.close() } catch {}
  }, [failWatchers, stopLoop])

  const setButton = useCallback((index, pressed) => {
    if (!Number.isInteger(index) || index < 0 || index > 11) return
    const bit = 1 << index
    if (pressed) heldMask.current |= bit
    else heldMask.current &= ~bit
  }, [])

  const approve = useCallback((id) => {
    send({ t: 'approve', id })
    setRequests((list) => list.filter((item) => item.id !== id))
  }, [send])
  const reject = useCallback((id) => {
    send({ t: 'reject', id })
    setRequests((list) => list.filter((item) => item.id !== id))
  }, [send])
  const kick = useCallback((id) => {
    send({ t: 'kick', id })
  }, [send])

  return {
    active, phase, room, role, peers, requests, readyList, error, tick, epoch, selfId: selfIdState, handedOff,
    create, join, stop, approve, reject, kick, setButton,
  }
}
