import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { keyOfCode } from '../keyboard/native-keys.js'
import {
  acceptAnswer,
  acceptCandidate,
  acquireShareStream,
  canRelayFlash,
  canShareFlash,
  captureRuffleStream,
  createHostPeer,
  loadFlashIceServers,
  ruffleCanvas,
  startRuffleFrameRelay,
} from './flash-share.js'
import { waitForAudioTrack } from './flash-audio.js'
import { useNativeBack } from '../native-back.js'
import { copyText } from '../clipboard.js'
import { markNetplayRoom } from '../netplay-local.js'
import { serviceOrigin } from '../service-origin.js'
import { readProfile } from '../profile.js'
import './flash-share.css'

const savedName = () => {
  try { return localStorage.getItem('feplayname') || '' } catch { return '' }
}

const RTC_FALLBACK_TIMEOUT_MS = 5000

/** Host side of Flash shared control: a small in-game panel that opens a room, approves guests and streams the
 *  Ruffle canvas over one peer connection per guest. If WebRTC cannot connect, the same room socket relays JPEG
 *  frames and guest keys as a fallback (video + input; audio remains WebRTC-only). */
export function FlashSharePanel({ game, playerElement, audioStream, onRemoteKey }) {
  const [status, setStatus] = useState('idle')
  const [room, setRoom] = useState('')
  const [peers, setPeers] = useState([])
  const [requests, setRequests] = useState([])
  const [error, setError] = useState('')
  const [wsRelay, setWsRelay] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [inviteNotice, setInviteNotice] = useState('')
  const startTimer = useRef(0)
  const socket = useRef(null)
  const links = useRef(new Map())
  const stream = useRef(null)
  const relayRef = useRef(null)
  const relayStarting = useRef(false)
  const relaySeq = useRef(0)
  const heldKeys = useRef(new Map())
  const pointerIds = useRef(new Map())
  const pointerSeq = useRef(1)
  const generation = useRef(0)

  const send = (message) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }
  const sendBinary = (bytes) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 512 * 1024) ws.send(bytes)
  }
  const signal = (payload, to) => send({ t: 'sig', to, payload })

  const inject = (key) => {
    if (!playerElement) return
    if (onRemoteKey) {
      onRemoteKey(key)
      return
    }
    const type = key.action === 'down' ? 'keydown' : 'keyup'
    // Ruffle only reads keys while its player owns the focus. A host who clicked the share controls (or anything
    // else) must not make a guest's key disappear.
    if (document.activeElement !== playerElement) playerElement.focus({ preventScroll: true })
    const event = new KeyboardEvent(type, { key: keyOfCode(key.code), code: key.code, bubbles: true, cancelable: true })
    playerElement.dispatchEvent(event)
  }

  const pointerIdFor = (id) => {
    if (!pointerIds.current.has(id)) pointerIds.current.set(id, pointerSeq.current++)
    return pointerIds.current.get(id)
  }

  /** Replays a guest's click/touch/drag on the host's Ruffle canvas. Coordinates arrive normalized to the game image,
   *  so the same gesture lands on the same spot regardless of the two screens' sizes or letterboxing. */
  const injectPointer = (id, pointer) => {
    if (!playerElement) return
    // Ruffle renders inside a shadow root and listens on its canvas there; an event dispatched on the
    // <ruffle-player> host never crosses into the shadow tree, so the movie would never see the click.
    const target = ruffleCanvas(playerElement) || playerElement
    const rect = target.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    if (pointer.action === 'down') {
      try { if (document.activeElement !== playerElement) playerElement.focus({ preventScroll: true }) } catch {}
    }
    const x = rect.left + Math.min(1, Math.max(0, pointer.x)) * rect.width
    const y = rect.top + Math.min(1, Math.max(0, pointer.y)) * rect.height
    const type = pointer.action === 'down' ? 'pointerdown'
      : pointer.action === 'move' ? 'pointermove'
        : pointer.action === 'up' ? 'pointerup' : 'pointercancel'
    const released = pointer.action === 'up' || pointer.action === 'cancel'
    const event = new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true,
      clientX: x, clientY: y, screenX: x, screenY: y,
      button: 0, buttons: released ? 0 : 1, pressure: released ? 0 : 0.5,
      pointerId: pointerIdFor(id), pointerType: 'mouse', isPrimary: true, width: 1, height: 1,
    })
    target.dispatchEvent(event)
  }

  const receiveKey = (id, key) => {
    if (!id) return
    const held = heldKeys.current.get(id) || new Set()
    const alreadyHeld = [...heldKeys.current.entries()].some(([other, keys]) => other !== id && keys.has(key.code))
    if (key.action === 'down') {
      if (held.has(key.code)) return
      held.add(key.code)
      heldKeys.current.set(id, held)
      if (!alreadyHeld) inject(key)
    } else {
      if (!held.delete(key.code)) return
      if (!held.size) heldKeys.current.delete(id)
      if (!alreadyHeld) inject(key)
    }
  }

  const releaseKeys = (id) => {
    for (const code of [...(heldKeys.current.get(id) || [])]) receiveKey(id, { action: 'up', code })
  }

  const stopRelayCapture = () => {
    relaySeq.current += 1
    relayRef.current?.stop?.()
    relayRef.current = null
    relayStarting.current = false
    setWsRelay(false)
  }

  const syncRelayCapture = () => {
    const active = [...links.current.values()].some((link) => link.relay)
    if (!active) { stopRelayCapture(); return }
    setWsRelay(true)
    if (relayRef.current || relayStarting.current) return
    relayStarting.current = true
    const seq = relaySeq.current
    startRuffleFrameRelay(playerElement, { send: sendBinary })
      .then((handle) => {
        if (seq !== relaySeq.current) { handle.stop(); return }
        relayRef.current = handle
      })
      .catch((why) => {
        if (seq !== relaySeq.current) return
        relayStarting.current = false
        setWsRelay(false)
        setError(why?.message || '无法传输画面')
      })
      .finally(() => {
        if (seq === relaySeq.current) relayStarting.current = false
      })
  }

  const setLinkRelay = (link, on) => {
    if (!link) return
    link.relay = on
    syncRelayCapture()
  }

  const dropLink = (id) => {
    releaseKeys(id)
    const link = links.current.get(id)
    if (!link) return
    links.current.delete(id)
    if (link.fallbackTimer) clearTimeout(link.fallbackTimer)
    try { link.close?.() } catch {}
    syncRelayCapture()
  }

  const closePeers = () => {
    for (const id of [...heldKeys.current.keys()]) releaseKeys(id)
    for (const link of links.current.values()) {
      if (link.fallbackTimer) clearTimeout(link.fallbackTimer)
      try { link.close?.() } catch {}
    }
    links.current.clear()
    stopRelayCapture()
    if (stream.current?.__xiaochaoFrameTimer) clearInterval(stream.current.__xiaochaoFrameTimer)
    stream.current?.getTracks?.().forEach((track) => track.stop())
    stream.current = null
  }
  const stop = () => {
    generation.current += 1
    send({ t: 'bye' })
    const ws = socket.current
    socket.current = null
    ws?.close()
    clearTimeout(startTimer.current)
    closePeers()
    setStatus('idle')
    setRoom('')
    setHidden(false)
    setInviteNotice('')
    setError('')
    setWsRelay(false)
    setPeers([])
    setRequests([])
    pointerIds.current.clear()
  }
  useEffect(() => () => {
    generation.current += 1
    clearTimeout(startTimer.current)
    const ws = socket.current
    socket.current = null
    ws?.close()
    closePeers()
  }, [])

  useNativeBack(status !== 'idle', stop, { escape: true })

  const handleLinkState = (id, state) => {
    const link = links.current.get(id)
    if (!link) return
    if (state === 'connected') {
      link.connected = true
      if (link.fallbackTimer) { clearTimeout(link.fallbackTimer); link.fallbackTimer = null }
      if (link.relay) setLinkRelay(link, false)
      return
    }
    if (state === 'failed' || state === 'disconnected') {
      link.connected = false
      setLinkRelay(link, true)
    }
  }

  const start = () => {
    if (socket.current) return
    if (!canShareFlash(playerElement) && !canRelayFlash(playerElement)) {
      setError('游戏画面还没有准备好，稍后再试。')
      setStatus('error')
      return
    }
    setError('')
    setStatus('connecting')
    let ws
    try { ws = new WebSocket(flashPlayUrl({ mode: 'create', name: savedName() || readProfile().name })) } catch {
      setError('无法打开联机连接。')
      setStatus('error')
      return
    }
    socket.current = ws
    const fail = (problem) => {
      if (socket.current !== ws) return
      stop()
      setError(problem)
      setStatus('error')
    }
    startTimer.current = setTimeout(() => fail('创建房间超时，请检查网络。'), 12_000)
    // Data-plane play does not cross this socket. A minute ping keeps the room alive for long sessions; the server
    // refreshes its 30-minute TTL on any authenticated message.
    const keepAlive = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'keepalive' }))
    }, 60 * 1000)
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', pass: '', gameId: game.file, gameName: game.name || '' }))
    ws.onmessage = async (event) => {
      if (socket.current !== ws) return
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'ready' && message.role === 'host') {
        clearTimeout(startTimer.current)
        markNetplayRoom()
        setRoom(message.room)
        setStatus('sharing')
        return
      }
      if (message.type === 'joinreq') { setRequests((list) => [...list.filter((item) => item.id !== message.id), message]); return }
      if (message.type === 'peers') {
        setPeers(message.list)
        const present = new Set(message.list.map((peer) => peer.id))
        for (const id of [...links.current.keys()]) if (!present.has(id)) dropLink(id)
        return
      }
      if (message.type === 'key') { receiveKey(message.from, { action: message.action, code: message.code }); return }
      if (message.type === 'pointer') { injectPointer(message.from, message); return }
      if (message.type === 'signal') {
        const peer = links.current.get(message.from)
        if (!peer?.pc) return
        try {
          if (message.payload?.type === 'answer') await acceptAnswer(peer.pc, message.payload.sdp)
          if (message.payload?.type === 'candidate') await acceptCandidate(peer.pc, message.payload.candidate)
        } catch { /* the guest may have left mid-negotiation */ }
        return
      }
      if (message.type === 'error') fail(message.message)
    }
    ws.onerror = () => fail('共享服务连接失败，请检查网络。')
    ws.onclose = () => {
      clearInterval(keepAlive)
      fail('房间连接已断开。你可以重新创建房间。')
    }
  }

  const copyInvite = async () => {
    try {
      const url = new URL('/', serviceOrigin() || window.location.origin)
      url.hash = '/flash-room?room=' + encodeURIComponent(room)
      await copyText(url.href)
      setInviteNotice('邀请链接已复制')
    } catch {
      setInviteNotice('复制失败，请手动把房间号发给朋友。')
    }
  }

  const approve = async (request) => {
    const token = generation.current
    const roomSocket = socket.current
    const valid = () => generation.current === token && socket.current === roomSocket && roomSocket?.readyState === WebSocket.OPEN
    if (!valid()) return
    send({ t: 'approve', id: request.id })
    setRequests((list) => list.filter((item) => item.id !== request.id))
    try {
      let link = null
      if (canShareFlash(playerElement)) {
        try {
          // TURN credentials are short-lived: refresh them for each newly approved guest instead of reusing the ones
          // fetched when the room was created.
          await loadFlashIceServers()
          if (!valid()) return
          await acquireShareStream(stream, valid, () => captureRuffleStream(playerElement))
          if (!valid()) return
          await waitForAudioTrack(audioStream)
          if (!valid()) return
          link = await createHostPeer({
            stream: stream.current,
            audioStream,
            guestId: request.id,
            send: (payload, to) => { if (valid()) signal(payload, to) },
            onKey: (key) => { if (valid()) receiveKey(request.id, key) },
            onPointer: (pointer) => { if (valid()) injectPointer(request.id, pointer) },
            onState: (state) => { if (valid()) handleLinkState(request.id, state) },
          })
          if (!valid()) { link.close(); return }
        } catch { /* WebRTC could not start for this guest; the WS relay below still shares the picture */ }
      }
      if (!valid()) { link?.close?.(); return }
      if (!link) {
        if (!canRelayFlash(playerElement)) { setError('游戏画面还没有准备好，稍后再试'); return }
        link = { pc: null, channel: null, start: async () => {}, close: () => {}, relay: true }
      }
      links.current.set(request.id, link)
      if (!link.pc) { setLinkRelay(link, true); return }
      link.fallbackTimer = setTimeout(() => {
        if (links.current.get(request.id) === link && !link.connected) setLinkRelay(link, true)
      }, RTC_FALLBACK_TIMEOUT_MS)
      try {
        await link.start()
        if (!valid()) { link.close(); return }
      } catch {
        if (!valid()) { link.close(); return }
        if (canRelayFlash(playerElement)) setLinkRelay(link, true)
        else throw new Error('无法连接画面分享')
      }
    } catch (why) {
      if (valid()) setError(why?.message || '无法开始分享画面')
    }
  }

  const reject = (request) => {
    send({ t: 'reject', id: request.id })
    setRequests((list) => list.filter((item) => item.id !== request.id))
  }

  const kick = (peer) => {
    send({ t: 'kick', id: peer.id })
    dropLink(peer.id)
    setPeers((list) => list.filter((item) => item.id !== peer.id))
  }

  if (status === 'idle') {
    return <button type="button" className="flashShareStart" onClick={start} aria-label="联机">联机</button>
  }
  if (hidden) {
    return <button type="button" className="flashShareMini" onClick={() => setHidden(false)} aria-label="展开联机面板">
      <span>{requests.length ? `${requests.length} 人申请加入` : `联机中${room ? ` · ${room}` : ''}`}</span><b>展开</b>
    </button>
  }
  return <section className="flashSharePanel" role="region" aria-label="联机">
    <header>
      <strong>联机</strong>
      <span className="flashShareActions">
        <Button size="mini" fill="outline" onClick={() => setHidden(true)} aria-label="隐藏联机面板">隐藏</Button>
        <Button size="mini" fill="outline" onClick={stop}>结束</Button>
      </span>
    </header>
    {status === 'connecting' && <p>正在创建房间…</p>}
    {room && <div className="flashShareRoom"><span>房间号 <b>{room}</b></span><Button size="small" fill="outline" onClick={copyInvite}>复制邀请</Button></div>}
    {inviteNotice && <p className="flashShareHint" role="status">{inviteNotice}</p>}
    {status === 'error' && <Button color="primary" size="small" onClick={start}>重新创建</Button>}
    {error && <p className="flashShareError" role="alert">{error}</p>}
    {requests.map((request) => <div className="flashShareRequest" key={request.id}>
      <span>{request.name} 请求加入</span>
      <span>
        <Button size="mini" color="primary" onClick={() => approve(request)}>同意</Button>
        <Button size="mini" fill="outline" onClick={() => reject(request)}>拒绝</Button>
      </span>
    </div>)}
    {peers.filter((peer) => peer.role === 'guest').map((peer) => <div className="flashShareRequest" key={peer.id}>
      <span>{peer.name}</span>
      <Button size="mini" fill="outline" color="danger" onClick={() => kick(peer)}>移出</Button>
    </div>)}
    <p className="flashShareHint">队友看到你的画面，可以用键盘、鼠标或触摸一起操作。</p>
    {wsRelay && <p className="flashShareHint" role="status">网络直连未建立，已切换为图片传输（不含声音）。</p>}
  </section>
}
