import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { flashPlayUrl, readPlayMessage } from '../netplay.js'
import { keyOfCode } from '../keyboard/native-keys.js'
import { acceptAnswer, acceptCandidate, canShareFlash, captureRuffleStream, createHostPeer, loadFlashIceServers } from './flash-share.js'
import { waitForAudioTrack } from './flash-audio.js'
import './flash-share.css'

const savedName = () => {
  try { return localStorage.getItem('feplayname') || '' } catch { return '' }
}

/** Host side of Flash shared control: a small in-game panel that opens a room, approves guests and streams the
 *  Ruffle canvas over one peer connection per guest. Guest keys arrive on a DataChannel and are replayed as keyboard. */
export function FlashSharePanel({ game, playerElement, audioStream }) {
  const [status, setStatus] = useState('idle')
  const [room, setRoom] = useState('')
  const [peers, setPeers] = useState([])
  const [requests, setRequests] = useState([])
  const [lastKey, setLastKey] = useState('')
  const [error, setError] = useState('')
  const socket = useRef(null)
  const links = useRef(new Map())
  const stream = useRef(null)

  const send = (message) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }
  const signal = (payload, to) => send({ t: 'sig', to, payload })

  const inject = (key) => {
    if (!playerElement) return
    const type = key.action === 'down' ? 'keydown' : 'keyup'
    if (document.activeElement === document.body) playerElement.focus({ preventScroll: true })
    playerElement.dispatchEvent(new KeyboardEvent(type, { key: keyOfCode(key.code), code: key.code, bubbles: true, cancelable: true }))
    setLastKey(`${key.action === 'down' ? '按下' : '松开'} ${key.code}`)
  }

  const closePeers = () => {
    for (const peer of links.current.values()) { try { peer.close() } catch {} }
    links.current.clear()
    if (stream.current?.__xiaochaoFrameTimer) clearInterval(stream.current.__xiaochaoFrameTimer)
    stream.current?.getTracks?.().forEach((track) => track.stop())
    stream.current = null
  }
  const stop = () => {
    send({ t: 'bye' })
    socket.current?.close()
    socket.current = null
    closePeers()
    setStatus('idle')
    setRoom('')
    setPeers([])
    setRequests([])
    setLastKey('')
  }
  useEffect(() => () => { socket.current?.close(); closePeers() }, [])

  const start = async () => {
    await loadFlashIceServers()
    if (!canShareFlash(playerElement)) { setError('游戏画面还没有准备好，稍后再试'); return }
    setError('')
    setStatus('connecting')
    const ws = new WebSocket(flashPlayUrl({ mode: 'create', name: savedName() || 'Host' }))
    socket.current = ws
    // Data-plane play does not cross this socket. A minute ping keeps the room alive for long sessions; the server
    // refreshes its 30-minute TTL on any authenticated message.
    const keepAlive = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'keepalive' }))
    }, 60 * 1000)
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', pass: '', gameId: game.file }))
    ws.onmessage = async (event) => {
      const message = readPlayMessage(event.data)
      if (!message) return
      if (message.type === 'ready' && message.role === 'host') {
        setRoom(message.room)
        setStatus('sharing')
        return
      }
      if (message.type === 'joinreq') { setRequests((list) => [...list.filter((item) => item.id !== message.id), message]); return }
      if (message.type === 'peers') {
        setPeers(message.list)
        const present = new Set(message.list.map((peer) => peer.id))
        for (const [id, peer] of links.current) if (!present.has(id)) { try { peer.close() } catch {}; links.current.delete(id) }
        return
      }
      if (message.type === 'signal') {
        const peer = links.current.get(message.from)
        if (!peer) return
        try {
          if (message.payload?.type === 'answer') await acceptAnswer(peer.pc, message.payload.sdp)
          if (message.payload?.type === 'candidate') await acceptCandidate(peer.pc, message.payload.candidate)
        } catch { /* the guest may have left mid-negotiation */ }
        return
      }
      if (message.type === 'error') { setError(message.message); setStatus('error'); ws.close() }
    }
    ws.onerror = () => { setError('共享控制服务连接失败'); setStatus('error') }
    ws.onclose = () => {
      clearInterval(keepAlive)
      if (socket.current === ws) { socket.current = null; setStatus((value) => (value === 'error' ? value : 'idle')) }
    }
  }

  const approve = async (request) => {
    send({ t: 'approve', id: request.id })
    setRequests((list) => list.filter((item) => item.id !== request.id))
    try {
      // TURN credentials are short-lived: refresh them for each newly approved guest instead of reusing the ones
      // fetched when the room was created.
      await loadFlashIceServers()
      stream.current ||= await captureRuffleStream(playerElement)
      await waitForAudioTrack(audioStream)
      const link = await createHostPeer({
        stream: stream.current,
        audioStream,
        guestId: request.id,
        send: signal,
        onKey: inject,
        onState: (state) => { if (state === 'closed' || state === 'failed') { links.current.delete(request.id) } },
      })
      links.current.set(request.id, link)
      await link.start()
    } catch (why) {
      setError(why?.message || '无法开始分享画面')
    }
  }

  const reject = (request) => {
    send({ t: 'reject', id: request.id })
    setRequests((list) => list.filter((item) => item.id !== request.id))
  }

  const kick = (peer) => {
    send({ t: 'kick', id: peer.id })
    const link = links.current.get(peer.id)
    if (link) { try { link.close() } catch {}; links.current.delete(peer.id) }
    setPeers((list) => list.filter((item) => item.id !== peer.id))
  }

  if (status === 'idle') {
    return <button type="button" className="flashShareStart" onClick={start} aria-label="共享联机">共享</button>
  }
  return <section className="flashSharePanel" role="dialog" aria-label="共享联机">
    <header>
      <strong>共享联机</strong>
      <Button size="mini" fill="outline" onClick={stop}>结束</Button>
    </header>
    {status === 'connecting' && <p>正在创建房间…</p>}
    {room && <p className="flashShareRoom">房间号 <b>{room}</b></p>}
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
    <p className="flashShareHint">客人画面来自这台设备；客人按键会进入这个游戏</p>
    {lastKey && <p className="flashShareKey" role="status">{lastKey}</p>}
  </section>
}