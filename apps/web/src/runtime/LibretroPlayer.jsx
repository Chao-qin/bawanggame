import { useEffect, useRef, useState } from 'react'
import { libretroAtKey, libretroRunnerUrl, libretroSramKey, libretroStateKey, readLibretroMessage } from '../libretro.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { createLibretroInput, LIBRETRO_DEFAULT_TRIGGERS, LIBRETRO_KEYS } from '../keyboard/libretro-input.js'
import { FlashSharePanel } from './FlashSharePanel.jsx'
import { INPUT_ENGINE_URL } from '../keyboard/system.js'
import { loadClassic } from './loadScript.js'
import './libretro-player.css'

const storage = () => { try { return window.localStorage } catch { return null } }

/** EmulatorJS runs in a same-origin frame. The parent only relays the battery save and save state over postMessage,
 *  so the core can be replaced without touching the app's storage. */
export function LibretroPlayer({ game, onExit }) {
  const frame = useRef(null)
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const [saveProblem, setSaveProblem] = useState(false)
  const [shareCanvas, setShareCanvas] = useState(null)
  const src = libretroRunnerUrl(game.file)

  useEffect(() => {
    setShareCanvas(null)
    if (status !== 'ready') return undefined
    let timer = 0
    const findCanvas = () => {
      try {
        const canvas = frame.current?.contentDocument?.querySelector('#game canvas')
        if (canvas) { setShareCanvas(canvas); return }
      } catch { return }
      timer = setTimeout(findCanvas, 500)
    }
    findCanvas()
    return () => clearTimeout(timer)
  }, [status, game.file, attempt])

  const remoteKey = ({ action, code }) => {
    const index = LIBRETRO_KEYS[code]
    if (index === undefined) return
    try {
      const player = /\.(gb|gbc|gba)$/i.test(game.file) ? 0 : 1
      frame.current?.contentWindow?.EJS_emulator?.gameManager?.simulateInput(player, index, action === 'down' ? 1 : 0)
    } catch { /* frame can be removed during room teardown */ }
  }

  useEffect(() => {
    if (status !== 'ready') return undefined
    let active = true
    let controller
    const install = async () => {
      const win = frame.current?.contentWindow
      if (!win?.document) return
      await loadClassic(INPUT_ENGINE_URL)
      if (!win.InputMapping) await new Promise((resolve, reject) => {
        const script = win.document.createElement('script')
        script.src = INPUT_ENGINE_URL
        script.onload = resolve
        script.onerror = reject
        win.document.head.appendChild(script)
      })
      if (!active) return
      win.__XIAOCHAO_INPUT_PROFILE__ = window.__XIAOCHAO_INPUT_PROFILE__ || { triggers: LIBRETRO_DEFAULT_TRIGGERS }
      controller = createLibretroInput(win, game.file)
      if (!controller) return
      window.__XIAOCHAO_INPUT_CONTROLLER__ = controller
      window.dispatchEvent(new CustomEvent('xiaochao:inputcontroller'))
    }
    install().catch(() => {})
    return () => {
      active = false
      controller?.destroy()
      if (window.__XIAOCHAO_INPUT_CONTROLLER__ === controller) delete window.__XIAOCHAO_INPUT_CONTROLLER__
      window.dispatchEvent(new CustomEvent('xiaochao:inputcontroller'))
    }
  }, [status, game.file, attempt])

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
          state: store?.getItem(libretroAtKey('prefer-sram.' + game.file)) ? '' : store?.getItem(libretroStateKey(game.file)) || '',
        }
        frame.current?.contentWindow?.postMessage({ source: 'xiaochao-app', type: 'save-data', payload }, '*')
        return
      }
      if (message.type === 'sram' || message.type === 'state') setSaveProblem(!message.payload)
    }
    window.addEventListener('message', receive)
    return () => {
      window.removeEventListener('message', receive)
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
    {status === 'ready' && shareCanvas && <FlashSharePanel game={game} playerElement={shareCanvas} onRemoteKey={remoteKey} />}
  </div>
}
