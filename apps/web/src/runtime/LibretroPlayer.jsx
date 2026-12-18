import { useEffect, useRef, useState } from 'react'
import { libretroAtKey, libretroRunnerUrl, libretroSramKey, libretroStateKey, readLibretroMessage } from '../libretro.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import './libretro-player.css'

const storage = () => { try { return window.localStorage } catch { return null } }

/** EmulatorJS runs in a same-origin frame. The parent only relays the battery save and save state over postMessage,
 *  so the core can be replaced without touching the app's storage. */
export function LibretroPlayer({ game, onExit }) {
  const frame = useRef(null)
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const [saveProblem, setSaveProblem] = useState(false)
  const src = libretroRunnerUrl(game.file)

  useEffect(() => {
    if (!src) return undefined
    const store = storage()
    const targetFrame = frame.current
    const receive = (event) => {
      if (event.source !== frame.current?.contentWindow) return
      const message = readLibretroMessage(event.data)
      if (!message) return
      if (message.type === 'ready') {
        setStatus('ready')
        const payload = {
          sram: store?.getItem(libretroSramKey(game.file)) || '',
          state: store?.getItem(libretroStateKey(game.file)) || '',
        }
        frame.current?.contentWindow?.postMessage({ source: 'xiaochao-app', type: 'save-data', payload }, '*')
        return
      }
      if (!message.payload || (message.type !== 'sram' && message.type !== 'state')) return
      try {
        if (!store) throw new Error('Local storage unavailable')
        if (message.type === 'sram') {
          store.setItem(libretroSramKey(game.file), message.payload)
          store.setItem(libretroAtKey(game.file), String(Date.now()))
        } else {
          store.setItem(libretroStateKey(game.file), message.payload)
        }
        setSaveProblem(false)
      } catch { setSaveProblem(true) }
    }
    window.addEventListener('message', receive)
    return () => {
      window.removeEventListener('message', receive)
      targetFrame?.contentWindow?.postMessage({ source: 'xiaochao-app', type: 'save-now' }, '*')
    }
  }, [game.file, src, attempt])

  useEffect(() => {
    if (!src || status !== 'loading') return undefined
    const timeout = setTimeout(() => setStatus('failed'), 45_000)
    return () => clearTimeout(timeout)
  }, [src, status, attempt])

  if (!src) return <RuntimeFailure message="这个经典主机游戏的入口无效。" onAction={null} onLeave={onExit} />
  const retry = () => { setStatus('loading'); setAttempt((value) => value + 1) }
  return <div className="libretroStage" data-status={status}>
    {status !== 'failed' && <iframe key={attempt} ref={frame} className="libretroFrame" title={game.name || '经典主机游戏'} src={src}
      allow="autoplay; fullscreen; gamepad" onError={() => setStatus('failed')} />}
    {status === 'loading' && <RuntimeLoading label="正在准备经典主机…" />}
    {status === 'failed' && <RuntimeFailure message="主机核心未能启动，请重试。" onAction={retry} onLeave={onExit} />}
    {status === 'ready' && saveProblem && <p className="html5Notice" role="alert">保存失败：本机存储空间不足或不可用。</p>}
  </div>
}