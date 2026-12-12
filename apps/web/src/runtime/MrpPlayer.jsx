import { useEffect, useRef, useState } from 'react'
import { reportError } from '../error-reporting.js'
import { PhoneMarkup } from './PhoneMarkup.jsx'
import { readable } from '../readable.js'
import { createRuntimeSession, loadClassicInOrder, loadStyle } from './loadScript.js'
import { cleanupRuntimeArtifacts } from './cleanup.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { claimRuntimeDocument, RUNTIME_ALREADY_BOOTED } from './runtime-boot.js'
import { resolveMrpFileUrl } from '../maopao.js'

export function MrpPlayer({ game, onExit, onReady }) {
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
    const session = createRuntimeSession()
    window.__XIAOCHAO_RUNTIME_SESSION__ = session
    ;(async () => {
      try {
        // A game outside the packed set loads from the public mirror (maopao.js).
        const fileUrl = await resolveMrpFileUrl(game.file)
        if (!alive || !session.active) return
        window.__XIAOCHAO_RUNTIME_MRP_URL = fileUrl
        await Promise.all(styles.map((src) => loadStyle(src, session)))
        await loadClassicInOrder(['/config/i18n.js', '/config/settings.js', '/runtime/j2me/touch-layout.js', '/ui-feedback.js', '/keypad-canvas.js', '/runtime/j2me/input-mapping.js', '/touchpad.js', '/maopao/vmrp_v1.0/midi.js', '/mrp-runtime.js', '/runtime/mrp/vmrp/vmrp.js'], session)
        if (!alive || !session.active) return
        setLoading(false)
        callbacks.current.onReady?.()
      } catch (e) {
        if (alive && session.active) {
          reportError(e, { kind: 'runtime', context: 'maopao:startup' })
          session.invalidate()
          cleanupRuntimeArtifacts()
          setLoading(false)
          setError(readable(e, '模拟器无法启动，请重新加载。'))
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
      if (window.__XIAOCHAO_RUNTIME_SESSION__ === session) delete window.__XIAOCHAO_RUNTIME_SESSION__
      if (window.__XIAOCHAO_REQUEST_EXIT) delete window.__XIAOCHAO_REQUEST_EXIT
      cleanupRuntimeArtifacts()
    }
  }, [game.file])
  return <div className="runtime-view">{loading && !error ? <RuntimeLoading label="正在启动游戏…" /> : null}{error ? <RuntimeFailure message={error} /> : <PhoneMarkup mrp />}</div>
}
