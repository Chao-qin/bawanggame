import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { copyText } from '../clipboard.js'
import { NETPLAY_MODES, NETPLAY_NETS, netplayUrl, readNetplayMessage, roomCode } from '../netplay.js'
import { readProfile } from '../profile.js'
import { markNetplayRoom } from '../netplay-local.js'
import { Chip } from './Chip.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const MODE_LABEL = { create: '创建房间', join: '加入房间', near: '与附近的人玩' }

function savedName() {
  try { return localStorage.getItem('btname') || '' } catch { return '' }
}

/** L1 联机大厅: create/join a J2ME room over the existing /__bt service; the game still uses its own 联机 menu. */
export function NetplayPage({ onOpenGames }) {
  const [mode, setMode] = useState('create')
  const [name, setName] = useState(() => savedName() || readProfile().name)
  const [createRoom, setCreateRoom] = useState(() => roomCode())
  const [createPass, setCreatePass] = useState(() => String(Math.floor(Math.random() * 9000) + 1000))
  const [joinRoom, setJoinRoom] = useState('')
  const [joinPass, setJoinPass] = useState('')
  const [room, setRoom] = mode === 'create' ? [createRoom, setCreateRoom] : [joinRoom, setJoinRoom]
  const [pass, setPass] = mode === 'create' ? [createPass, setCreatePass] : [joinPass, setJoinPass]
  const [net, setNet] = useState('auto')
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [peers, setPeers] = useState({ count: 0, list: [] })
  const [addr, setAddr] = useState('')
  const [notice, setNotice] = useState('')
  const socket = useRef(null)
  const handshake = useRef(0)
  const active = status === 'ready' || status === 'connecting'
  const stopHandshake = () => clearTimeout(handshake.current)

  const close = () => {
    const previous = socket.current
    socket.current = null
    previous?.close()
    stopHandshake()
    setStatus('idle')
    setError('')
    setNotice('')
    setAddr('')
    setPeers({ count: 0, list: [] })
  }
  useEffect(() => () => {
    stopHandshake()
    const previous = socket.current
    socket.current = null
    previous?.close()
  }, [])

  const connect = (event) => {
    event.preventDefault()
    if (active) return
    if (!name.trim() || (mode !== 'near' && !room.trim())) {
      setError(!name.trim() ? '请填写游戏里的名字。' : '请填写房间名称。')
      return
    }
    close()
    setError('')
    setNotice('')
    setStatus('connecting')
    try { localStorage.setItem('btname', name.trim()) } catch {}
    const url = netplayUrl({ mode, room: mode === 'near' ? '' : room.trim(), pass: mode === 'near' ? '' : pass, name: name.trim(), net, addr })
    let ws
    try { ws = new WebSocket(url) } catch (why) { setError(why?.message || '无法连接联机服务'); setStatus('error'); return }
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
      if (message.type === 'ready') { stopHandshake(); setAddr(message.addr); setStatus('ready'); setNotice('已进入房间大厅'); markNetplayRoom(); return }
      if (message.type === 'peers') { setPeers({ count: message.count, list: message.list }); return }
      if (message.type === 'error') fail(message.message)
    }
    ws.onerror = () => fail('联机服务连接失败，请检查网络。')
    ws.onclose = () => fail('连接已断开，可以重新进入。')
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

  const label = MODE_LABEL[mode]
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text as="h2" size="heading">{label}</Text>
      <Text size="meta" tone="muted">先选联机方式。进入房间后选择支持蓝牙联机的 Java 游戏，游戏里的「联机」会填入本次房间。</Text>
      <div className="settingsChips" role="group" aria-label="联机方式">
        {NETPLAY_MODES.map((id) => <Chip key={id} selected={mode === id} onClick={() => { close(); setMode(id) }}>{MODE_LABEL[id]}</Chip>)}
      </div>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <form className="netplayForm" onSubmit={connect}>
      <fieldset disabled={active}>
      <label className="netplayField"><Text size="meta" tone="muted">游戏里的名字</Text>
        <input value={name} maxLength={16} autoComplete="nickname" spellCheck={false} onChange={(event) => setName(event.target.value)} />
      </label>
      {mode !== 'near' && <>
        <label className="netplayField"><Text size="meta" tone="muted">房间名称</Text>
          <input value={room} maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => setRoom(event.target.value)} />
        </label>
        <label className="netplayField"><Text size="meta" tone="muted">房间密码（可选）</Text>
          <input value={pass} type="password" maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => setPass(event.target.value)} />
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
    </SurfaceCard>

    {error && <StateView state="error" title="联机失败" description={error} />}
    {status === 'ready' && <SurfaceCard padding="none">
      <ListRow title={mode === 'near' ? '附近玩家' : `房间 ${room}`} subtitle={mode === 'near' ? '同一网络内的玩家' : pass ? '有房间密码' : '无房间密码'} meta={`${peers.count} 人`} />
      <ListRow title="我的地址" subtitle={addr || '—'} meta={net === 'turn' ? 'TURN' : '自动'} />
      {peers.list.length > 0 && <ListRow title="成员" subtitle={peers.list.join(' · ')} />}
    </SurfaceCard>}
    {notice && <Text className="saveCenterNotice" role="status" tone="accent">{notice}</Text>}
  </div>
}