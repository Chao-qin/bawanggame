import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { markNetplayRoom } from '../netplay-local.js'
import { readProfile } from '../profile.js'
import { acceptCandidate, acceptGuestOffer, FLASH_FRAME_VIDEO, keyMessage, loadFlashIceServers, parseFlashFrame } from '../runtime/flash-share.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import { Badge } from './Badge.js'
import './settings-page.css'
import './netplay-lobby.css'

const savedName = () => {
  try { return localStorage.getItem('feplayname') || readProfile().name } catch { return readProfile().name }
}

export function FlashNetplayPage({ invite = '', onOpenGames }) {
  const [name, setName] = useState(savedName)
  const [pass, setPass] = useState('')
  const [room, setRoom] = useState(invite)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [peers, setPeers] = useState([])
  const [selfId, setSelfId] = useState('')
  const [remote, setRemote] = useState(null)
  const [frameUrl, setFrameUrl] = useState(null)
  const socket = useRef(null)
  const guestPc = useRef(null)
  const guestChannel = useRef(null)
  const pendingIce = useRef([])
  const video = useRef(null)
  const stage = useRef(null)
  const handshake = useRef(0)
  const frameRef = useRef(null)
  const offerVersion = useRef(0)
  const active = ['connecting', 'waiting', 'ready'].includes(status)

  const stop = () => {
    offerVersion.current += 1
    clearTimeout(handshake.current)
    const ws = socket.current
    socket.current = null
    ws?.close()
    guestPc.current?.close()
    guestPc.current = null
    guestChannel.current = null
    pendingIce.current = []
    if (frameRef.current) URL.revokeObjectURL(frameRef.current)
    frameRef.current = null
  }
  useEffect(() => stop, [])

  const close = () => {
    stop()
    setStatus('idle')
    setError('')
    setPeers([])
    setSelfId('')
    setRemote(null)
    setFrameUrl(null)
  }

  const connect = (event) => {
    event.preventDefault()
    if (active) return
    const code = room.trim().toLowerCase()
    if (!name.trim() || !/^[a-z0-9]{6}$/.test(code)) {
      setError(!name.trim() ? '请填写你在房间里显示的名字。' : '请输入房主给你的六位房间号。')
      return
    }
    close()
    setRoom(code)
    setStatus('connecting')
    try { localStorage.setItem('feplayname', name.trim()) } catch {}
    let ws
    try { ws = new WebSocket(flashPlayUrl({ mode: 'join', room: code, name: name.trim() })) } catch {
      setError('无法打开联机连接。')
      setStatus('error')
      return
    }
    ws.binaryType = 'arraybuffer'
    socket.current = ws
    const current = () => socket.current === ws
    const send = (payload) => { if (current() && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)) }
    const fail = (problem) => {
      if (!current()) return
      close()
      setStatus('error')
      setError(problem)
    }
    handshake.current = setTimeout(() => fail('连接超时，请检查网络后重试。'), 12_000)
    ws.onopen = () => send({ t: 'auth', pass })
    let accepted = false
    ws.onmessage = async (event) => {
      if (!current()) return
      if (event.data instanceof ArrayBuffer) {
        if (!accepted) return
        const frame = parseFlashFrame(event.data)
        if (!frame || frame.kind !== FLASH_FRAME_VIDEO) return
        const url = URL.createObjectURL(new Blob([frame.payload], { type: 'image/jpeg' }))
        if (frameRef.current) URL.revokeObjectURL(frameRef.current)
        frameRef.current = url
        setFrameUrl(url)
        return
      }
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'ready') {
        clearTimeout(handshake.current)
        accepted = true
        markNetplayRoom()
        setSelfId(message.id || '')
        setStatus('ready')
      } else if (message.type === 'wait') {
        clearTimeout(handshake.current)
        setStatus('waiting')
      } else if (message.type === 'peers') {
        setPeers(message.list)
      } else if (message.type === 'error') {
        fail(message.message)
      } else if (message.type === 'signal' && accepted) {
        try {
          if (message.payload?.type === 'candidate') {
            if (guestPc.current) await acceptCandidate(guestPc.current, message.payload.candidate)
            else pendingIce.current.push(message.payload.candidate)
          } else if (message.payload?.type === 'offer') {
            const version = ++offerVersion.current
            const ownsOffer = () => current() && offerVersion.current === version
            guestPc.current?.close()
            guestPc.current = null
            guestChannel.current = null
            await loadFlashIceServers()
            if (!ownsOffer()) return
            const link = await acceptGuestOffer({
              sdp: message.payload.sdp,
              send: (payload) => { if (ownsOffer()) send({ t: 'sig', to: '', payload }) },
              onStream: (value) => { if (ownsOffer()) setRemote(value) },
              onState: (state) => { if (ownsOffer() && (state === 'failed' || state === 'closed')) setRemote(null) },
            })
            if (!ownsOffer()) { link.pc.close(); return }
            guestPc.current = link.pc
            guestChannel.current = link.channel
            for (const candidate of pendingIce.current.splice(0)) await acceptCandidate(link.pc, candidate)
          }
        } catch {
          // The host can still switch to relay frames when a peer connection fails.
          if (current() && !guestPc.current) setRemote(null)
        }
      }
    }
    ws.onerror = () => fail('无法连接共享服务，请检查网络。')
    ws.onclose = () => fail('共享连接已断开，可以再次请求加入。')
  }

  useEffect(() => {
    if (!video.current || !remote) return
    video.current.srcObject = remote
    video.current.play?.().catch(() => {})
  }, [remote])

  const held = useRef(new Set())
  const sendKey = (action, code) => {
    const ch = guestChannel.current?.current
    const ws = socket.current
    if (ch?.readyState === 'open') { ch.send(keyMessage(action, code)); return true }
    if (ws?.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ t: 'key', action, code })); return true }
    return false
  }
  const releaseKeys = () => {
    for (const code of held.current) sendKey('up', code)
    held.current.clear()
  }
  const playing = status === 'ready' && Boolean(remote || frameUrl)
  // Guests should be able to press a key as soon as the picture appears: the stage takes focus, and key events are
  // listened for on the window so clicking the page background cannot silently stop a guest's controls.
  useEffect(() => {
    if (!playing) return undefined
    stage.current?.focus({ preventScroll: true })
    const typing = (target) => target instanceof HTMLElement
      && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    const keyDown = (event) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      if (event.key === 'Escape' || event.key === 'Tab' || typing(event.target) || !event.code) return
      if (!sendKey('down', event.code)) return
      held.current.add(event.code)
      event.preventDefault()
    }
    const keyUp = (event) => {
      if (held.current.delete(event.code)) {
        sendKey('up', event.code)
        event.preventDefault()
      }
    }
    const blur = () => releaseKeys()
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', blur)
    return () => {
      releaseKeys()
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', blur)
    }
  }, [playing])

  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text as="h2" size="heading">加入朋友的共享游戏</Text>
      <Text size="meta" tone="muted">使用房主发来的链接或房间号。房主同意后，你可以在共享画面里操作游戏。</Text>
      <Button fill="outline" onClick={onOpenGames}>选择 Flash 游戏并主持</Button>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <form className="netplayForm" onSubmit={connect}>
        <fieldset disabled={active}>
          <label className="netplayField">你的名字<input value={name} maxLength={24} autoComplete="nickname" onChange={(event) => setName(event.target.value)} /></label>
          <label className="netplayField">房间号<input value={room} maxLength={6} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="六位房间号" onChange={(event) => setRoom(event.target.value)} /></label>
          <label className="netplayField">房间密码（可选）<input value={pass} type="password" maxLength={80} autoComplete="off" onChange={(event) => setPass(event.target.value)} /></label>
        </fieldset>
        <div className="settingsChips netplayActions">
          {!active && <Button type="submit" color="primary">{status === 'error' ? '重新加入' : '请求加入'}</Button>}
          {active && <Button fill="outline" onClick={close}>{status === 'ready' ? '离开房间' : '取消请求'}</Button>}
        </div>
      </form>
    </SurfaceCard>

    {status === 'connecting' && <StateView state="loading" title="正在连接房间" />}
    {status === 'waiting' && <StateView state="loading" title="等候房主确认" description="房主同意后会自动进入房间。" />}
    {error && <StateView state="error" title="加入房间遇到问题" description={error} />}
    {status === 'ready' && <>
      <SurfaceCard padding="md" className="netplayReadyCard">
        <div className="netplayReadyHead">
          <div>
            <Text as="h3" size="title">房间 {room}</Text>
            <Text size="meta" tone="muted">房主共享画面，已批准的客人可以用自己的键盘和手柄操作</Text>
          </div>
          <Badge tone="success">{peers.length} / 4 人</Badge>
        </div>
        <div className="netplaySeatGrid" aria-label="房间座位">
          {Array.from({ length: 4 }, (_, index) => {
            const peer = peers[index]
            return peer
              ? <div key={peer.id || index} className={`netplaySeat${peer.id && peer.id === selfId ? ' isMe' : ''}`}>
                <span className="netplaySeatAvatar" aria-hidden="true">{[...String(peer.name || '?')][0].toUpperCase()}</span>
                <span className="netplaySeatText"><b>{peer.name}</b><small>{peer.role === 'host' ? '房主' : '客人'}</small></span>
              </div>
              : <div key={`empty-${index}`} className="netplaySeat isEmpty" aria-label="空位">
                <span className="netplaySeatAvatar" aria-hidden="true">+</span>
                <span className="netplaySeatText"><b>空位</b><small>{index + 1}</small></span>
              </div>
          })}
        </div>
      </SurfaceCard>
      <SurfaceCard padding="md">
        {playing ? <div ref={stage} role="group" tabIndex={0} aria-label="房主画面，可直接用键盘操作" onBlur={releaseKeys} onClick={() => stage.current?.focus({ preventScroll: true })}>
          {remote ? <video ref={video} className="flashShareVideo" autoPlay playsInline aria-label="房主画面" onClick={() => { stage.current?.focus({ preventScroll: true }); video.current?.play?.().catch(() => {}) }} />
            : <img src={frameUrl} className="flashShareVideo" alt="房主画面" />}
        </div> : <StateView state="loading" title="正在接收房主画面" />}
      </SurfaceCard>
    </>}
  </div>
}
