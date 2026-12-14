import { useEffect, useRef, useState } from 'react'
import { reportError } from '../error-reporting.js'
import { PhoneMarkup } from './PhoneMarkup.jsx'
import { readable } from '../readable.js'
import { createRuntimeSession, loadClassicInOrder, loadStyle } from './loadScript.js'
import { cleanupRuntimeArtifacts } from './cleanup.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { claimRuntimeDocument, RUNTIME_ALREADY_BOOTED } from './runtime-boot.js'
import { resolveMrpSource } from '../maopao.js'
import { downloads } from '../downloads.js'
import { runtimeInputBridge } from './RuntimeKeypad.jsx'
import { useRuntimeHost } from './use-runtime-host.js'

export function MrpPlayer({ game, onExit, onReady }) {
  const hostAnchor = useRef(null)
  useRuntimeHost({ runtime: 'mrp', game, containerRef: hostAnchor, input: runtimeInputBridge, saves: { flush: () => window.MrpSaves?.flush?.() } })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const callbacks = useRef({ onExit, onReady })
  callbacks.current = { onExit, onReady }
  useEffect(() => {
    if (!claimRuntimeDocument('mrp')) {
      setLoading(false)
      setError(RUNTIME_ALREADY_BOOTED)
      return undefined
    }
    // The game's own exitApp lands in Emscripten's quit hook (mrp-runtime.js); hand it to the player,
    // like the j2me runtime's showExitScreen. The frame is about to be removed, so the last writes are flushed first:
    // an automatic save must commit before the document (and its IndexedDB transaction) goes away.
    const requestExit = () => {
      let settled = false
      const leave = () => {
        if (settled) return
        settled = true
        callbacks.current.onExit?.()
      }
      try {
        const flush = window.MrpSaves?.flush?.()
        if (flush && typeof flush.then === 'function') flush.then(leave, leave)
        else leave()
      } catch (_) {
        leave()
      }
      // A blocked or unavailable store must not trap the player in a dead game.
      setTimeout(leave, 1500)
    }
    window.__XIAOCHAO_REQUEST_EXIT = requestExit
    document.body.classList.add('runtime-active')
    window.__XIAOCHAO_RUNTIME_MRP = game.file
    const styles = ['/style/main.css', '/style/feedback.css']
    let alive = true
    let mrpObjectUrl = ''
    const session = createRuntimeSession()
    window.__XIAOCHAO_RUNTIME_SESSION__ = session
    ;(async () => {
      try {
        // A game outside the packed set loads from the public mirror (maopao.js). Fetch it through the page's queue
        // first: the emulator only sees a ready blob, so a refresh resumes the download instead of starting over.
        const source = await resolveMrpSource(game.file)
        const blob = await downloads().fetchBlob({ id: `runtime:mrp:${game.file}`, url: source.url, total: source.size || undefined, label: game.name || game.file, kind: 'mrp' })
        if (!alive || !session.active) return
        mrpObjectUrl = URL.createObjectURL(blob)
        window.__XIAOCHAO_RUNTIME_MRP_URL = mrpObjectUrl
        // The object URL owns the bytes from here; the download store no longer has to keep them.
        downloads().ack(`runtime:mrp:${game.file}`).catch(() => {})
        await Promise.all(styles.map((src) => loadStyle(src, session)))
        await loadClassicInOrder(['/config/i18n.js', '/config/settings.js', '/runtime/j2me/touch-layout.js', '/ui-feedback.js', '/keypad-canvas.js', '/runtime/j2me/input-mapping.js', '/touchpad.js', '/maopao/vmrp_v1.0/midi.js', '/mrp-runtime.js', '/runtime/mrp/vmrp/vmrp.js'], session)
        if (!alive || !session.active) return
        setLoading(false)
        callbacks.current.onReady?.()
      } catch (e) {
        if (alive && session.active) {
          if (e?.code !== 'cancelled') reportError(e, { kind: 'runtime', context: 'maopao:startup' })
          session.invalidate()
          cleanupRuntimeArtifacts()
          if (mrpObjectUrl) {
            URL.revokeObjectURL(mrpObjectUrl)
            mrpObjectUrl = ''
            window.__XIAOCHAO_RUNTIME_MRP_URL = ''
          }
          setLoading(false)
          setError(e?.code === 'cancelled' ? '下载已取消，请重新加载。' : readable(e, '模拟器无法启动，请重新加载。'))
        }
      }
    })()
    return () => {
      alive = false
      session.invalidate()
      try { if (window.Module && window.Module._setEventEnable) window.Module._setEventEnable(false) } catch (_) {}
      try { window.js_stopSound && window.js_stopSound() } catch (_) {}
      document.body.classList.remove('runtime-active')
      window.__XIAOCHAO_RUNTIME_MRP = ''
      window.__XIAOCHAO_RUNTIME_MRP_URL = ''
      if (mrpObjectUrl) URL.revokeObjectURL(mrpObjectUrl)
      if (window.__XIAOCHAO_RUNTIME_SESSION__ === session) delete window.__XIAOCHAO_RUNTIME_SESSION__
      if (window.__XIAOCHAO_REQUEST_EXIT) delete window.__XIAOCHAO_REQUEST_EXIT
      cleanupRuntimeArtifacts()
    }
  }, [game.file])
  return <div ref={hostAnchor} className="runtime-view">{loading && !error ? <RuntimeLoading label="正在启动游戏…" /> : null}{error ? <RuntimeFailure message={error} /> : <PhoneMarkup mrp />}</div>
}
