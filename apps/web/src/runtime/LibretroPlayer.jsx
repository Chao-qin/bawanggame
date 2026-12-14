import { useEffect, useRef, useState } from 'react'
import { libretroAtKey, libretroRunnerUrl, libretroSramKey, libretroStateKey, readLibretroMessage } from '../libretro.js'
import './libretro-player.css'

const storage = () => { try { return window.localStorage } catch { return null } }

/** EmulatorJS runs in a same-origin frame. The parent only relays the battery save and save state over postMessage,
 *  so the core can be replaced without touching the app's storage. */
export function LibretroPlayer({ game }) {
  const frame = useRef(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const src = libretroRunnerUrl(game.file)

  useEffect(() => {
    if (!src) return undefined
    const store = storage()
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
      if (!store) return
      if (message.type === 'sram' && message.payload) { store.setItem(libretroSramKey(game.file), message.payload); store.setItem(libretroAtKey(game.file), String(Date.now())) }
      if (message.type === 'state' && message.payload) store.setItem(libretroStateKey(game.file), message.payload)
    }
    window.addEventListener('message', receive)
    return () => {
      window.removeEventListener('message', receive)
      frame.current?.contentWindow?.postMessage({ source: 'xiaochao-app', type: 'save-now' }, '*')
    }
  }, [game.file, src])

  if (!src) return <div className="libretroStage libretroError" role="alert">这个经典主机游戏的入口无效。</div>
  return <div className="libretroStage" data-status={status}>
    <iframe ref={frame} className="libretroFrame" title={game.name || '经典主机游戏'} src={src}
      allow="autoplay; fullscreen; gamepad" onError={() => setError('游戏窗口加载失败')} />
    {error && <p className="libretroFailure" role="alert">{error}</p>}
  </div>
}