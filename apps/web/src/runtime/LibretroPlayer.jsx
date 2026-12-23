import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { libretroAtKey, libretroNameKey, libretroRunnerUrl, libretroSaveKey, libretroSramKey, libretroStateKey, readLibretroMessage } from '../libretro.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { applyLibretroTargets, createLibretroInput, LIBRETRO_KEYS } from '../keyboard/libretro-input.js'
import { FlashKeypad } from './FlashKeypad.jsx'
import { FlashSharePanel } from './FlashSharePanel.jsx'
import { createControllerInputBridge } from './input-host.js'
import { effectiveLayout, effectiveOpacity, effectivePlacement } from './keypad-prefs.js'
import { useKeypadPrefs, useViewportOrientation } from './RuntimeKeypad.jsx'
import { INPUT_ENGINE_URL, screenKeypad } from '../keyboard/system.js'
import { loadClassic } from './loadScript.js'
import { get as getLocalRom } from '../localRoms.js'
import {
  base64ToBytes, bytesToBase64, LIBRETRO_SLOT_PREFIX, listLibretroSaves, readLibretroSlot, removeLibretroSave,
  restoreLibretroSave, saveLibretroSlot,
} from './libretro-saves.js'
import './libretro-player.css'

const storage = () => { try { return window.localStorage } catch { return null } }
const SAVE_API = '__XIAOCHAO_LIBRETRO_SAVES__'

/** EmulatorJS runs in a same-origin frame. The parent owns the keyboard/scheme controller, the on-screen gamepad, the
 *  share panel and the save bridge; the runner frame only plays the ROM. Local ROMs are read from IndexedDB and handed
 *  to the frame through a revocable blob URL; their save key is namespaced by record id so equal file names stay apart. */
export function LibretroPlayer({ game, onExit }) {
  const frame = useRef(null)
  const [frameElement, setFrameElement] = useState(null)
  const keypadInput = useRef(null)
  if (!keypadInput.current) keypadInput.current = createControllerInputBridge()
  const setFrame = useCallback((node) => {
    frame.current = node
    setFrameElement(node)
  }, [])
  const local = game.local === true
  const [localRecord, setLocalRecord] = useState(null)
  const [localError, setLocalError] = useState('')
  const [localUrl, setLocalUrl] = useState('')
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const [saveProblem, setSaveProblem] = useState(false)
  const [shareCanvas, setShareCanvas] = useState(null)
  const [keypadPrefs, updateKeypadPrefs] = useKeypadPrefs('libretro')
  const layout = effectiveLayout(keypadPrefs, useViewportOrientation())

  useEffect(() => {
    loadClassic(INPUT_ENGINE_URL).catch(() => {})
  }, [])

  // The same orientation contract as the phone and Flash runtimes: body[data-orientation] drives the keypad halves
  // and the toolbar. The lobby gets its body back on exit.
  useLayoutEffect(() => {
    document.body.dataset.orientation = layout
    return () => { delete document.body.dataset.orientation }
  }, [layout])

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

  // One scheme controller in the parent document handles physical keys, gamepads and the on-screen keypad. Keys pressed
  // while the frame has the focus are forwarded into it; EmulatorJS's own keyboard/gamepad bindings are disabled in the
  // runner so a key is never handled twice.
  useEffect(() => {
    if (status !== 'ready') return undefined
    let active = true
    let controller = null
    let detach = () => {}
    const install = async () => {
      await loadClassic(INPUT_ENGINE_URL).catch(() => {})
      if (!active || !window.InputMapping) return
      const simulate = (index, pressed) => {
        try { frame.current?.contentWindow?.EJS_emulator?.gameManager?.simulateInput(0, index, pressed) } catch { /* frame can be gone */ }
      }
      controller = createLibretroInput(saveKey || game.file, simulate, window.InputMapping)
      if (!controller) return
      window.__XIAOCHAO_INPUT_CONTROLLER__ = controller
      window.dispatchEvent(new CustomEvent('xiaochao:inputcontroller'))
      const win = frame.current?.contentWindow
      const doc = win?.document
      if (!win || !doc) return
      const bound = (code) => {
        const triggers = controller.triggers()
        return Boolean(code) && Object.values(triggers).some((chords) => chords.some((chord) => chord.includes(code)))
      }
      const forward = (event) => {
        const handled = bound(event.code || event.key)
        controller.physicalKey({ code: event.code, key: event.key, repeat: event.repeat }, event.type === 'keydown')
        if (handled) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      }
      const release = () => controller.releasePhysicalKeys?.()
      doc.addEventListener('keydown', forward, true)
      doc.addEventListener('keyup', forward, true)
      win.addEventListener('blur', release)
      detach = () => {
        doc.removeEventListener('keydown', forward, true)
        doc.removeEventListener('keyup', forward, true)
        win.removeEventListener('blur', release)
      }
    }
    install().catch(() => {})
    return () => {
      active = false
      detach()
      controller?.destroy()
      if (window.__XIAOCHAO_INPUT_CONTROLLER__ === controller) delete window.__XIAOCHAO_INPUT_CONTROLLER__
      window.dispatchEvent(new CustomEvent('xiaochao:inputcontroller'))
    }
  }, [status, game.file, saveKey, attempt])

  // Settings → 存档 for a classic console: manual slots are our own named snapshots (state + battery), while the automatic
  // battery and quick-state rows stay visible and restorable. Restoring applies to the running core immediately.
  useEffect(() => {
    if (status !== 'ready' || !saveKey) return undefined
    const store = storage()
    const machine = () => frame.current?.contentWindow?.EJS_emulator?.gameManager
    const applyLive = (stateData, sramData) => {
      const emulator = machine()
      if (!emulator) return
      try {
        if (sramData && emulator.getSaveFilePath && emulator.FS?.writeFile) {
          emulator.FS.writeFile(emulator.getSaveFilePath(), base64ToBytes(sramData))
          emulator.loadSaveFiles?.()
        }
      } catch { /* a core without battery RAM refuses the write */ }
      try {
        if (stateData) emulator.loadState?.(base64ToBytes(stateData))
      } catch { /* an unsupported/损坏 state keeps the game running */ }
    }
    const api = {
      async list() {
        return listLibretroSaves(store)
          .filter((row) => row.file === saveKey)
          .sort((a, b) => b.at - a.at)
          .map((row) => ({
            key: row.key, name: row.name, at: row.at, size: row.bytes,
            auto: row.name === '电池存档' || row.name === '即时存档' || row.name === '即时存档备份',
          }))
      },
      async save(name) {
        const emulator = machine()
        if (!emulator) throw new Error('游戏还没有启动完成，稍后再试')
        emulator.saveSaveFiles?.()
        const sram = emulator.getSaveFile ? emulator.getSaveFile(false) : null
        const state = emulator.getState ? emulator.getState() : null
        if (!state?.length && !sram?.length) throw new Error('当前没有可保存的进度')
        return saveLibretroSlot(saveKey, name, {
          state: state?.length ? bytesToBase64(state) : '',
          sram: sram?.length ? bytesToBase64(sram) : '',
        }, store)
      },
      async restore(key) {
        const row = listLibretroSaves(store).find((item) => item.key === key)
        const slot = key.startsWith(LIBRETRO_SLOT_PREFIX) ? readLibretroSlot(key, store) : null
        const result = restoreLibretroSave(key, store)
        if (slot) applyLive(slot.state, slot.sram)
        else if (row?.name === '电池存档') {
          // A battery-only row is read when the core mounts, the same as starting the game again.
          setStatus('loading')
          setAttempt((value) => value + 1)
        } else if (row) applyLive(row.name.startsWith('即时存档') ? row.value : '', '')
        return result
      },
      async remove(key) { return removeLibretroSave(key, store) },
      size(slot) { return slot?.size || slot?.bytes || 0 },
    }
    window[SAVE_API] = api
    return () => { if (window[SAVE_API] === api) delete window[SAVE_API] }
  }, [status, saveKey, attempt])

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
    return () => window.removeEventListener('message', receive)
  }, [saveKey, src, attempt])

  useEffect(() => {
    if (!src || status !== 'loading') return undefined
    const timeout = setTimeout(() => setStatus('failed'), 45_000)
    return () => clearTimeout(timeout)
  }, [src, status, attempt])

  if (local && !localRecord && !localError) return <div className="runtime-view flashRuntimeView libretroStage" data-status="loading"><RuntimeLoading label="正在准备经典主机…" /></div>
  if (localError) return <RuntimeFailure message={localError} onAction={null} onLeave={onExit} />
  if (!src) return <RuntimeFailure message="这个经典主机游戏的入口无效。" onAction={null} onLeave={onExit} />
  const retry = () => { setStatus('loading'); setAttempt((value) => value + 1) }
  const placement = effectivePlacement(keypadPrefs, 'libretro')
  const halves = keypadPrefs.visible && placement === 'docked' && screenKeypad(keypadPrefs.style)?.split === true
  return <div className="runtime-view flashRuntimeView libretroStage" data-status={status} data-orientation={layout} data-halves={halves}
    data-keypad-style={keypadPrefs.style}
    onClick={(event) => {
      if (!event.currentTarget.contains(event.target)) return
      try { frame.current?.focus({ preventScroll: true }) } catch { /* the frame can be gone */ }
    }}>
    <div className="libretroFrameHost">
      {status !== 'failed' && <iframe key={attempt} ref={setFrame} className="libretroFrame" title={game.name || '经典主机游戏'} src={src}
        allow="autoplay; fullscreen; gamepad" onError={() => setStatus('failed')} />}
    </div>
    {status === 'loading' && <RuntimeLoading label="正在准备经典主机…" />}
    {status === 'failed' && <RuntimeFailure message="主机核心未能启动，请重试。" onAction={retry} onLeave={onExit} />}
    {status === 'ready' && saveProblem && <p className="html5Notice" role="alert">保存失败：本机存储空间不足或不可用。</p>}
    {status === 'ready' && shareCanvas && <FlashSharePanel game={game} playerElement={shareCanvas} onRemoteKey={remoteKey} />}
    {status === 'ready' && <FlashKeypad input={keypadInput.current} target={frameElement} visible={keypadPrefs.visible} layout={layout}
      opacity={effectiveOpacity(keypadPrefs, 'libretro')} prefs={keypadPrefs} update={updateKeypadPrefs} family="libretro" mapLayout={applyLibretroTargets} />}
  </div>
}
