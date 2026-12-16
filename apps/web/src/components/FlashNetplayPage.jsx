import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { copyText } from '../clipboard.js'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { acceptCandidate, acceptGuestOffer, FLASH_FRAME_VIDEO, keyMessage, loadFlashIceServers, parseFlashFrame } from '../runtime/flash-share.js'
import { Chip } from './Chip.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const savedName = () => {
  try { return localStorage.getItem('feplayname') || '' } catch { return '' }
}

/** L1 Flash 共享控制大厅: create/join a /__play room. The host approves guests and may kick them; the host player
 *  still streams the game, so this page only owns the signaling half until a game is opened. */
export function FlashNetplayPage() {
  const [mode, setMode] = useState('join')
  const [name, setName] = useState(() => savedName() || `Player${Math.floor(Math.random() * 90) + 10}`)
  const [pass, setPass] = useState('')
  const [gameId, setGameId] = useState('')
  const [room, setRoom] = useState('')
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [me, setMe] = useState(null)
  const [peers, setPeers] = useState([])
  const [requests, setRequests] = useState([])
  const socket = useRef(null)
  const meRef = useRef(null)
  const guestPc = useRef(null)
  const guestChannel = useRef(null)
  const pendingIce = useRef([])
  const video = useRef(null)
  const frameUrlRef = useRef(null)
  const [remote, setRemote] = useState(null)
  const [frameUrl, setFrameUrl] = useState(null)

  useEffect(() => { meRef.current = me }, [me])

  const clearFrame = () => {
    const previous = frameUrlRef.current
    frameUrlRef.current = null
    setFrameUrl(null)
    if (previous) URL.revokeObjectURL(previous)
  }

  const close = () => {
    guestPc.current?.close()
    guestPc.current = null
    guestChannel.current = null
    pendingIce.current = []
    setRemote(null)
    clearFrame()
    socket.current?.close()
    socket.current = null
    setStatus('idle')
    setMe(null)
    setPeers([])
    setRequests([])
  }
  useEffect(() => () => {
    guestPc.current?.close()
    socket.current?.close()
    const previous = frameUrlRef.current
    frameUrlRef.current = null
    if (previous) URL.revokeObjectURL(previous)
  }, [])

  const send = (message) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }

  const connect = () => {
    close()
    setError('')
    setNotice('')
    setStatus('connecting')
    try { localStorage.setItem('feplayname', name.trim()) } catch {}
    const ws = new WebSocket(flashPlayUrl({ mode, room: mode === 'join' ? room.trim().toLowerCase() : '', name: name.trim() }))
    ws.binaryType = 'arraybuffer'
    socket.current = ws
    ws.onopen = () => send({ t: 'auth', pass, gameId: gameId.trim() })
    ws.onmessage = async (event) => {
      if (event.data instanceof ArrayBuffer) {
        if (meRef.current?.role !== 'guest') return
        const frame = parseFlashFrame(event.data)
        if (!frame || frame.kind !== FLASH_FRAME_VIDEO) return
        const url = URL.createObjectURL(new Blob([frame.payload], { type: 'image/jpeg' }))
        const previous = frameUrlRef.current
        frameUrlRef.current = url
        setFrameUrl(url)
        if (previous) setTimeout(() => URL.revokeObjectURL(previous), 1000)
        return
      }
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'ready') {
        meRef.current = message
        setMe(message)
        setStatus('ready')
        if (message.role === 'host') setNotice('房间已创建，把房间号发给朋友')
        else setNotice('房主已同意，你已进入房间')
        return
      }
      if (message.type === 'wait') { setStatus('waiting'); return }
      if (message.type === 'peers') { setPeers(message.list); setRequests((list) => list.filter((item) => !message.list.some((peer) => peer.id === item.id))); return }
      if (message.type === 'joinreq') { setRequests((list) => [...list.filter((item) => item.id !== message.id), message]); return }
      if (message.type === 'signal' && meRef.current?.role === 'guest') {
        if (message.payload?.type === 'offer') {
          guestPc.current?.close()
          await loadFlashIceServers()
          const link = await acceptGuestOffer({
            sdp: message.payload.sdp,
            send: (payload) => send({ t: 'sig', to: '', payload }),
            onStream: setRemote,
            onState: (state) => { if (state === 'failed' || state === 'closed') setRemote(null) },
          })
          guestPc.current = link.pc
          guestChannel.current = link.channel
          for (const candidate of pendingIce.current.splice(0)) await acceptCandidate(link.pc, candidate)
        } else if (message.payload?.type === 'candidate') {
          if (guestPc.current) await acceptCandidate(guestPc.current, message.payload.candidate)
          else pendingIce.current.push(message.payload.candidate)
        }
        return
      }
      if (message.type === 'error') { setError(message.message); setStatus('error'); ws.close(); return }
    }
    ws.onerror = () => { setError('共享控制服务连接失败'); setStatus('error') }
    ws.onclose = () => { if (socket.current === ws) { socket.current = null; setStatus((value) => (value === 'error' ? value : 'idle')) } }
  }

  const decide = (request, approved) => {
    send({ t: approved ? 'approve' : 'reject', id: request.id })
    setRequests((list) => list.filter((item) => item.id !== request.id))
  }

  const kick = (peer) => {
    send({ t: 'kick', id: peer.id })
    setNotice(`${peer.name} 已被移出房间`)
  }

  const copyRoom = async () => {
    try {
      await copyText(`房间号：${me?.room || room}${pass ? `\n密码：${pass}` : ''}`)
      setNotice('房间信息已复制')
    } catch {
      setNotice('复制失败，请手动记录房间号')
    }
  }

  const isHost = me?.role === 'host'
  const isGuest = me?.role === 'guest'
  const guestViewing = isGuest && (Boolean(remote) || Boolean(frameUrl))
  const otherPeers = peers.filter((peer) => peer.id !== me?.id)

  useEffect(() => {
    if (!video.current || !remote) return
    video.current.srcObject = remote
    video.current.play?.().catch(() => {})
  }, [remote])

  useEffect(() => {
    if (!guestViewing) return undefined
    const sendKey = (action, code) => {
      const ch = guestChannel.current?.current
      if (ch?.readyState === 'open') { ch.send(keyMessage(action, code)); return true }
      const ws = socket.current
      if (ws?.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ t: 'key', action, code })); return true }
      return false
    }
    const down = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return
      if (!sendKey('down', event.code)) return
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(event.code)) event.preventDefault()
    }
    const up = (event) => {
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return
      sendKey('up', event.code)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [guestViewing])
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text as="h2" size="heading">{mode === 'create' ? '创建共享房间' : '加入共享房间'}</Text>
      <Text size="meta" tone="muted">房主在 Flash 游戏内点「共享」创建房间；客人在下面加入后会看到房主画面，按键会送进这个唯一游戏。</Text>
      <div className="settingsChips" role="group" aria-label="房间模式">
        <Chip selected={mode === 'join'} onClick={() => { close(); setMode('join') }}>加入</Chip>
        <Chip selected={mode === 'create'} onClick={() => { close(); setMode('create') }}>仅开房</Chip>
      </div>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <label className="netplayField"><Text size="meta" tone="muted">你的名字</Text>
        <input value={name} maxLength={24} autoComplete="nickname" spellCheck={false} onChange={(event) => setName(event.target.value)} />
      </label>
      {mode === 'join' && <label className="netplayField"><Text size="meta" tone="muted">房间号</Text>
        <input value={room} maxLength={6} autoComplete="off" spellCheck={false} placeholder="六位房间号" onChange={(event) => setRoom(event.target.value)} />
      </label>}
      <label className="netplayField"><Text size="meta" tone="muted">密码（可选）</Text>
        <input value={pass} maxLength={80} type="password" autoComplete="off" spellCheck={false} onChange={(event) => setPass(event.target.value)} />
      </label>
      {mode === 'create' && <label className="netplayField"><Text size="meta" tone="muted">游戏标识（可选）</Text>
        <input value={gameId} maxLength={120} autoComplete="off" spellCheck={false} placeholder="例如 games/flash/xxx.swf" onChange={(event) => setGameId(event.target.value)} />
      </label>}
      <div className="settingsChips">
        <Button color="primary" loading={status === 'connecting'} disabled={status === 'connecting'} onClick={connect}>
          <Text as="span" weight={700}>{status === 'ready' ? '重新进入' : mode === 'create' ? '创建房间' : '请求加入'}</Text>
        </Button>
        {status !== 'idle' && <Button fill="outline" onClick={close}><Text as="span">离开房间</Text></Button>}
        {isHost && <Button fill="outline" onClick={copyRoom}><Text as="span">复制房间信息</Text></Button>}
      </div>
    </SurfaceCard>

    {status === 'waiting' && <StateView state="loading" title="等待房主同意" description="房主同意后会自动进入房间。" />}
    {error && <StateView state="error" title="共享控制失败" description={error} />}
    {isGuest && status === 'ready' && <SurfaceCard padding="md">
      {remote ? <video ref={video} className="flashShareVideo" autoPlay playsInline tabIndex={0} aria-label="房主画面" onClick={() => video.current?.play?.().catch(() => {})} />
        : frameUrl ? <img src={frameUrl} className="flashShareVideo" alt="房主画面" />
        : <Text size="meta" tone="muted">正在接收房主画面…</Text>}
      <Text size="meta" tone="muted">{remote ? '按键会送进房主的游戏；点画面后可直接使用键盘。' : frameUrl ? '已通过 WS 中继接收画面；按键会送进房主的游戏。' : '房主同意并完成连接后，画面会自动出现。'}</Text>
    </SurfaceCard>}
    {status === 'ready' && <SurfaceCard padding="none">
      <ListRow title={isHost ? `房间 ${me?.room}` : '已进入房间'} subtitle={isHost ? (pass ? '需要密码' : '无密码') : `房主房间 ${me?.room}`} meta={isHost ? '房主' : '客人'} />
      {gameId && isHost && <ListRow title="游戏标识" subtitle={gameId} />}
      <ListRow title="成员" subtitle={peers.map((peer) => `${peer.name}${peer.role === 'host' ? '（房主）' : ''}`).join(' · ') || '—'} meta={`${peers.length} / 4 人`} />
    </SurfaceCard>}
    {isHost && requests.length > 0 && <SurfaceCard padding="none">
      {requests.map((request) => <ListRow key={request.id} title={`${request.name} 请求加入`} subtitle="同意后对方才能发送按键"
        actions={<span className="downloadPageActions">
          <Button size="mini" color="primary" onClick={() => decide(request, true)}>同意</Button>
          <Button size="mini" fill="outline" onClick={() => decide(request, false)}>拒绝</Button>
        </span>} />)}
    </SurfaceCard>}
    {isHost && otherPeers.length > 0 && <SurfaceCard padding="none">
      {otherPeers.map((peer) => <ListRow key={peer.id} title={peer.name} subtitle={peer.role === 'host' ? '房主' : '客人'} meta={peer.role === 'guest' ? '可移出' : ''}
        actions={peer.role === 'guest' ? <Button size="mini" fill="outline" color="danger" onClick={() => kick(peer)}>移出</Button> : null} />)}
    </SurfaceCard>}
    {notice && <Text className="saveCenterNotice" role="status" tone="accent">{notice}</Text>}
  </div>
}