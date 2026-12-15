import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { copyText } from '../clipboard.js'
import { NETPLAY_MODES, NETPLAY_NETS, netplayUrl, readNetplayMessage, roomCode } from '../netplay.js'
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
export function NetplayPage() {
  const [mode, setMode] = useState('create')
  const [name, setName] = useState(() => savedName() || `Player${Math.floor(Math.random() * 90) + 10}`)
  const [room, setRoom] = useState(() => roomCode())
  const [pass, setPass] = useState(() => String(Math.floor(Math.random() * 9000) + 1000))
  const [net, setNet] = useState('auto')
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [peers, setPeers] = useState({ count: 0, list: [] })
  const [addr, setAddr] = useState('')
  const [notice, setNotice] = useState('')
  const socket = useRef(null)

  const close = () => {
    socket.current?.close()
    socket.current = null
    setStatus('idle')
    setAddr('')
    setPeers({ count: 0, list: [] })
  }
  useEffect(() => () => socket.current?.close(), [])

  const connect = () => {
    close()
    setError('')
    setNotice('')
    setStatus('connecting')
    try { localStorage.setItem('btname', name.trim()) } catch {}
    const url = netplayUrl({ mode, room: mode === 'near' ? '' : room.trim(), pass: mode === 'near' ? '' : pass, name: name.trim(), net, addr })
    let ws
    try { ws = new WebSocket(url) } catch (why) { setError(why?.message || '无法连接联机服务'); setStatus('error'); return }
    socket.current = ws
    ws.onmessage = (event) => {
      const message = readNetplayMessage(event.data)
      if (!message) return
      if (message.type === 'ready') { setAddr(message.addr); setStatus('ready'); setNotice('已进入房间大厅'); markNetplayRoom(); return }
      if (message.type === 'peers') { setPeers({ count: message.count, list: message.list }); return }
      if (message.type === 'error') { setError(message.message); setStatus('error'); ws.close(); return }
    }
    ws.onerror = () => { setError('联机服务连接失败'); setStatus('error') }
    ws.onclose = () => { if (socket.current === ws) { socket.current = null; setStatus((value) => (value === 'error' ? value : 'idle')) } }
  }

  const copyRoom = async () => {
    try {
      await copyText(`房间：${room}\n密码：${pass}\n名字：${name}`)
      setNotice('房间信息已复制')
    } catch {
      setNotice('复制失败，请手动记录房间和密码')
    }
  }

  const label = MODE_LABEL[mode]
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text as="h2" size="heading">{label}</Text>
      <Text size="meta" tone="muted">联机大厅复用 Java 蓝牙房间服务；进入游戏后在游戏的「联机」菜单填写同一房间即可。</Text>
      <div className="settingsChips" role="group" aria-label="联机方式">
        {NETPLAY_MODES.map((id) => <Chip key={id} selected={mode === id} onClick={() => { close(); setMode(id) }}>{MODE_LABEL[id]}</Chip>)}
      </div>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <label className="netplayField"><Text size="meta" tone="muted">游戏里的名字</Text>
        <input value={name} maxLength={16} autoComplete="nickname" spellCheck={false} onChange={(event) => setName(event.target.value)} />
      </label>
      {mode !== 'near' && <>
        <label className="netplayField"><Text size="meta" tone="muted">房间名称</Text>
          <input value={room} maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => setRoom(event.target.value)} />
        </label>
        <label className="netplayField"><Text size="meta" tone="muted">密码</Text>
          <input value={pass} maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => setPass(event.target.value)} />
        </label>
      </>}
      {mode === 'create' && <div className="settingsChips" role="group" aria-label="连接方式">
        {NETPLAY_NETS.map((id) => <Chip key={id} selected={net === id} onClick={() => setNet(id)}>{id === 'auto' ? '自动' : id.toUpperCase()}</Chip>)}
      </div>}
      <div className="settingsChips">
        <Button color="primary" loading={status === 'connecting'} disabled={status === 'connecting'} onClick={connect}>
          <Text as="span" weight={700}>{status === 'ready' ? '重新进入' : label}</Text>
        </Button>
        {status === 'ready' && <Button fill="outline" onClick={close}><Text as="span">离开房间</Text></Button>}
        {status === 'ready' && mode === 'create' && <Button fill="outline" onClick={copyRoom}><Text as="span">复制房间信息</Text></Button>}
      </div>
    </SurfaceCard>

    {error && <StateView state="error" title="联机失败" description={error} />}
    {status === 'ready' && <SurfaceCard padding="none">
      <ListRow title={mode === 'near' ? '附近玩家' : `房间 ${room}`} subtitle={mode === 'near' ? '同一网络内的玩家' : `密码 ${pass}`} meta={`${peers.count} 人`} />
      <ListRow title="我的地址" subtitle={addr || '—'} meta={net === 'turn' ? 'TURN' : '自动'} />
      {peers.list.length > 0 && <ListRow title="成员" subtitle={peers.list.join(' · ')} />}
    </SurfaceCard>}
    {notice && <Text className="saveCenterNotice" role="status" tone="accent">{notice}</Text>}
  </div>
}