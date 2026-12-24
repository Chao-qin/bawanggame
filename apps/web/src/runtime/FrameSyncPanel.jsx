import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { copyText } from '../clipboard.js'
import { readProfile } from '../profile.js'
import './flash-share.css'
import './frame-sync.css'

const savedName = () => {
  try { return localStorage.getItem('feplayname') || readProfile().name || '' } catch { return readProfile().name || '' }
}
const ROOM_CODE = /^[a-z0-9]{6}$/

function statusText(sync, readyCount) {
  if (sync.phase === 'connecting') return '正在连接…'
  if (sync.phase === 'waiting') return '等候房主确认加入…'
  if (sync.phase === 'readying') return '正在载入同款游戏…'
  if (sync.phase === 'resyncing') return '检测到状态分歧，正在回放输入重同步…'
  if (sync.phase === 'running') return `帧同步进行中 · 已推进 ${sync.tick || 0} 帧`
  if (sync.phase === 'error') return sync.error || '联机遇到问题'
  if (sync.peers.length < 2) return '等待朋友输入房间号加入…'
  if (readyCount < sync.peers.length) return `等待玩家就绪 · ${readyCount}/${sync.peers.length}`
  return '已全部就绪，即将开始…'
}

/** In-game frame-sync room panel for classic consoles: create or join by room code, approve guests, show lockstep
 *  readiness and divergence recovery. It reuses the Flash share panel's visual shell so both runtimes feel the same. */
export function FrameSyncPanel({ game, sync }) {
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const handoffHidden = useRef(false)
  const [name, setName] = useState(savedName)
  const [pass, setPass] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [formError, setFormError] = useState('')
  const [copyNotice, setCopyNotice] = useState('')
  const active = ['connecting', 'waiting', 'readying', 'ready', 'running', 'resyncing'].includes(sync.phase) || sync.active
  const readyCount = sync.peers.filter((peer) => sync.readyList.includes(peer.id)).length

  useEffect(() => {
    if (sync.phase === 'idle') return
    setOpen(true)
    // A session launched from the room page starts on the game screen: keep its status as a small chip instead of
    // covering the picture, and let the player expand it. Legacy in-game rooms keep opening the full panel.
    if (sync.handedOff && !handoffHidden.current && sync.phase !== 'error') {
      handoffHidden.current = true
      setHidden(true)
    }
  }, [sync.phase, sync.handedOff])

  useNativeBack(open, () => {
    if (sync.phase === 'idle') setOpen(false)
    else if (hidden) setHidden(false)
    else setHidden(true)
  }, { escape: true })

  const createRoom = () => {
    const clean = name.trim()
    if (!clean) { setFormError('请填写你在房间里显示的名字。'); return }
    setFormError('')
    sync.create({ name: clean, pass })
  }
  const joinRoom = () => {
    const clean = name.trim()
    const code = joinCode.trim().toLowerCase()
    if (!clean) { setFormError('请填写你在房间里显示的名字。'); return }
    if (!ROOM_CODE.test(code)) { setFormError('请输入房主给你的六位房间号。'); return }
    setFormError('')
    sync.join({ name: clean, code, pass })
  }
  const copyInvite = async () => {
    try {
      await copyText(`房间号 ${sync.room}：打开同一款游戏（${game.name || game.file}），在联机大厅点「输入房间号」→「加入经典主机房间」加入。`)
      setCopyNotice('房间号已复制，发给朋友即可')
    } catch {
      setCopyNotice('复制失败，请手动把房间号发给朋友。')
    }
  }
  const close = () => {
    sync.stop()
    setOpen(false)
    setHidden(false)
    setFormError('')
    setCopyNotice('')
  }

  if (!open) {
    return <button type="button" className="flashShareStart" onClick={() => setOpen(true)} aria-label="帧同步联机">联机</button>
  }
  if (hidden) {
    return <button type="button" className="flashShareMini" onClick={() => setHidden(false)} aria-label="展开帧同步联机面板">
      <span>{sync.requests.length ? `${sync.requests.length} 人申请加入` : `帧同步${sync.room ? ` · ${sync.room}` : ''}`}</span><b>展开</b>
    </button>
  }
  return <section className="flashSharePanel frameSyncPanel" role="region" aria-label="帧同步联机">
    <header>
      <strong>帧同步联机</strong>
      <span className="flashShareActions">
        <Button size="mini" fill="outline" onClick={() => setHidden(true)} aria-label="隐藏联机面板">隐藏</Button>
        <Button size="mini" fill="outline" onClick={close}>{active ? '结束' : '关闭'}</Button>
      </span>
    </header>
    {sync.room && sync.phase !== 'error' && <div className="flashShareRoom">
      <span>房间号 <b>{sync.room}</b></span>
      <Button size="small" fill="outline" onClick={copyInvite}>复制房间号</Button>
    </div>}
    {copyNotice && sync.phase !== 'error' && <p className="flashShareHint" role="status">{copyNotice}</p>}
    {active && <>
      <p className={`frameSyncStatus${sync.phase === 'resyncing' ? ' isBusy' : ''}`} role="status">{statusText(sync, readyCount)}</p>
      {sync.phase === 'ready' && sync.peers.length < 2 && <p className="flashShareHint">把房间号发给朋友，对方在联机大厅输入房间号并加入后即可开始。</p>}
      {sync.peers.length > 0 && <div className="frameSyncPeers" aria-label="房间成员">
        {sync.peers.map((peer) => <span key={peer.id} className="frameSyncPeer">
          <b>{peer.name || '玩家'}</b><small>{peer.role === 'host' ? '房主' : '客人'}</small>
          {sync.phase !== 'waiting' && <i className={sync.readyList.includes(peer.id) || sync.phase === 'running' ? 'isReady' : ''}>
            {sync.phase === 'running' ? '同步中' : sync.readyList.includes(peer.id) ? '已就绪' : '准备中'}
          </i>}
          {sync.role === 'host' && peer.role === 'guest' && sync.phase !== 'waiting' && (
            <button type="button" className="frameSyncKick" onClick={() => sync.kick(peer.id)} aria-label={`移出 ${peer.name || '客人'}`}>移出</button>
          )}
        </span>)}
      </div>}
      {sync.requests.length > 0 && <div className="frameSyncRequests">
        {sync.requests.map((request) => <div key={request.id} className="flashShareRequest">
          <span>{request.name} 申请加入</span>
          <span>
            <Button size="mini" color="primary" onClick={() => sync.approve(request.id)}>同意</Button>
            <Button size="mini" fill="outline" onClick={() => sync.reject(request.id)}>拒绝</Button>
          </span>
        </div>)}
      </div>}
    </>}
    {!active && <>
      {sync.error && <p className="flashShareError" role="alert">{sync.error}</p>}
      <p className="flashShareHint">同一款游戏和相同版本才能联机；各端本地运行，只同步按键帧与状态校验，不走视频流。</p>
      <div className="frameSyncForm">
        <label className="frameSyncField">你的名字
          <input value={name} maxLength={24} autoComplete="nickname" onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="frameSyncField">房间密码（可选）
          <input value={pass} type="password" maxLength={80} autoComplete="off" onChange={(event) => setPass(event.target.value)} />
        </label>
        <Button type="button" color="primary" block onClick={createRoom}>创建帧同步房间</Button>
      </div>
      <div className="frameSyncJoin">
        <label className="frameSyncField">输入房间号加入
          <input value={joinCode} maxLength={6} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="六位房间号"
            onChange={(event) => setJoinCode(event.target.value)} />
        </label>
        <Button type="button" fill="outline" onClick={joinRoom}>加入房间</Button>
      </div>
      {formError && <p className="flashShareError" role="alert">{formError}</p>}
    </>}
  </section>
}
