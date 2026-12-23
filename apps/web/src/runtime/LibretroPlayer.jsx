import { useEffect, useRef, useState } from 'react'
import { libretroAtKey, libretroNameKey, libretroRunnerUrl, libretroSaveKey, libretroSramKey, libretroStateKey, readLibretroMessage } from '../libretro.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { createLibretroInput, LIBRETRO_DEFAULT_TRIGGERS, LIBRETRO_KEYS } from '../keyboard/libretro-input.js'
import { FlashSharePanel } from './FlashSharePanel.jsx'
import { INPUT_ENGINE_URL } from '../keyboard/system.js'
import { loadClassic } from './loadScript.js'
import { get as getLocalRom } from '../localRoms.js'
import './libretro-player.css'

const storage = () => { try { return window.localStorage } catch { return null } }

/** EmulatorJS runs in a same-origin frame. The parent only relays the battery save and save state over postMessage,
 *  so the core can be replaced without touching the app's storage. Local ROMs are read from IndexedDB and handed to
 *  the frame through a revocable blob URL; their save key is namespaced by record id so equal file names stay apart. */
export function LibretroPlayer({ game, onExit }) {
  const frame = useRef(null)
  const local = game.local === true
  const [localRecord, setLocalRecord] = useState(null)
  const [localError, setLocalError] = useState('')
  const [localUrl, setLocalUrl] = useState('')
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const [saveProblem, setSaveProblem] = useState(false)
  const [shareCanvas, setShareCanvas] = useState(null)

  useEffect(() => {
    if (!local) {
      setLocalRecord(null); setLocalError(''); setLocalUrl('')
      return undefined
    }
    let alive = true
    let created = ''
    setLocalRecord(null); setLocalError(''); setLocalUrl('')
    getLocalRom(game.file).then((record) => {
      if (!alive) return
      created = URL.createObjectURL(record.data)
      try { storage()?.setItem(libretroNameKey(`local:${record.id}`), record.name) } catch { /* metadata is best effort */ }
      setLocalRecord(record)
      setLocalUrl(created)
    }).catch((error) => {
      if (alive) setLocalError(error?.code === 'missing_record' ? '本机 ROM 不存在或已被卸载。' : '无法读取本机 ROM，本机存储可能不可用。')
    })
    return () => {
      alive = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [local, game.file])

  const saveKey = local ? (localRecord ? `local:${localRecord.id}` : '') : libretroSaveKey(game)
  const serverSystem = /\.gba$/i.test(game.file) ? 'gba' : /\.gbc$/i.test(game.file) ? 'gbc' : /\.gb$/i.test(game.file) ? 'gb' : 'nes'
  const system = local ? localRecord?.system : serverSystem
  const src = local
    ? (localRecord && localUrl && saveKey ? libretroRunnerUrl(game, { romUrl: localUrl, saveKey, system }) : null)
    : libretroRunnerUrl(game)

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
      const player = system === 'nes' ? 1 : 0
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
    if (!src || !saveKey) return undefined
    const store = storage()
    const receive = (event) => {
      if (event.source !== frame.current?.contentWindow) return
      const message = readLibretroMessage(event.data)
      if (!message) return
      if (message.type === 'ready') {
        setStatus('ready')
        const payload = {
          sram: store?.getItem(libretroSramKey(saveKey)) || '',
          state: store?.getItem(libretroAtKey('prefer-sram.' + saveKey)) ? '' : store?.getItem(libretroStateKey(saveKey)) || '',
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
  }, [saveKey, src, attempt])

  useEffect(() => {
    if (!src || status !== 'loading') return undefined
    const timeout = setTimeout(() => setStatus('failed'), 45_000)
    return () => clearTimeout(timeout)
  }, [src, status, attempt])

  if (local && !localRecord && !localError) return <div className="libretroStage" data-status="loading"><RuntimeLoading label="正在准备经典主机…" /></div>
  if (localError) return <RuntimeFailure message={localError} onAction={null} onLeave={onExit} />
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
