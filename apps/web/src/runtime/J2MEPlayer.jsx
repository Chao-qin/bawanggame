import { useEffect, useRef, useState } from 'react'
import { reportError } from '../error-reporting.js'
import { PhoneMarkup } from './PhoneMarkup.jsx'
import { readable } from '../readable.js'
import { createRuntimeSession, loadClassicInOrder, loadStyle } from './loadScript.js'
import { cleanupRuntimeArtifacts } from './cleanup.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { claimRuntimeDocument, RUNTIME_ALREADY_BOOTED } from './runtime-boot.js'
import { serviceOrigin } from '../service-origin.js'
import { downloads } from '../downloads.js'
import { runtimeInputBridge } from './RuntimeKeypad.jsx'
import { useRuntimeHost } from './use-runtime-host.js'

const styles = ['/style/main.css', '/style/lcdui.css', '/style/feedback.css']
const scripts = ['/config/i18n.js', '/ui-feedback.js', '/debug-graphics.js', '/libs/encoding.js', '/libs/webaudio-tinysynth.min.js', '/libs/PicoAudio.min.js', '/libs/picoaudio-synth.js', '/libs/BenzAMRRecorder.min.js', '/bld/native.js', '/config/default.js', '/config/settings.js', '/config/localjars.js', '/config/urlparams.js', '/screen.js', '/bld/j2me.js', '/bld/main-all.js', '/runtime/j2me/compat-i18n.js', '/debug-native.js', '/bld/lcdui.js', '/bld/net.js', '/btroom.js', '/bld/bt.js', '/bld/media.js', '/runtime/j2me/compat-vendor.js', '/bld/micro3d.js', '/bld/m3g.js', '/files.js', '/runtime/j2me/saves.js', '/runtime-extras.js', '/runtime/j2me/touch-layout.js', '/panel.js', '/keypad-canvas.js', '/runtime/j2me/input-mapping.js', '/touchpad.js', '/keymap.js']

export function J2MEPlayer({ game, onExit, onReady }) {
  const hostAnchor = useRef(null)
  useRuntimeHost({ runtime: 'j2me', game, containerRef: hostAnchor, input: runtimeInputBridge, saves: { flush: () => window.myflushAll?.() } })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState(null)
  // Latest callbacks without restarting the runtime when a parent re-renders with new function identities.
  const callbacks = useRef({ onExit, onReady })
  callbacks.current = { onExit, onReady }
  function applyRuntimeSettings() {
    const cfg = window.config
    if (!cfg) return
    document.body.dataset.theme = cfg.theme || 'classic'
    document.body.dataset.orientation = ['auto', 'portrait', 'landscape'].includes(cfg.orientation) ? cfg.orientation : 'auto'
    document.body.classList.toggle('fixed-screen', !!cfg.screen)
    const keypad = document.getElementById('keypad')
    if (keypad) keypad.className = 'keypad-' + (cfg.keypad | 0)
    window.TouchLayout?.apply(cfg.touchLayout)
    const gear = document.getElementById('gear')
    if (gear) gear.style.removeProperty('display')
  }
  useEffect(() => {
    if (!claimRuntimeDocument('j2me')) {
      setLoading(false)
      setError(RUNTIME_ALREADY_BOOTED)
      return undefined
    }
    // A game's own 退出游戏 leaves at once, but its memory-card files and record stores must reach storage first: the
    // frame is removed right after this, and an iframe's beforeunload does not run on removal.
    const requestExit = () => {
      let settled = false
      const leave = () => {
        if (settled) return
        settled = true
        callbacks.current.onExit?.()
      }
      try {
        if (window.myflushAll) {
          window.myflushAll(leave)
          setTimeout(leave, 1500)
          return
        }
      } catch (_) {}
      leave()
    }
    document.body.classList.add('runtime-active')
    window.__XIAOCHAO_RUNTIME__ = true
    // The catalog may provide an already escaped filename; main-all.js performs
    // the single URL encoding pass when it requests server-hosted jars.
    let jarFile = game.file
    try { jarFile = decodeURIComponent(jarFile) } catch {}
    window.__XIAOCHAO_RUNTIME_JAR = game.local ? `local:${jarFile}` : `jar/${jarFile}`
    let alive = true
    const session = createRuntimeSession()
    window.__XIAOCHAO_RUNTIME_SESSION__ = session
    // The runtime's own XHRs go through the page's download queue: progress, pause/cancel and resuming after a refresh
    // all stay in one place. A missing or failing queue falls back to the runtime's XHR inside bld/main-all.js.
    const queue = downloads()
    const label = game.name || game.file
    const bridge = {
      load(file, onProgress) {
        const id = `runtime:j2me:${file}`
        let off = null
        if (typeof onProgress === 'function') {
          off = queue.subscribe((jobs) => {
            const job = jobs.find((item) => item.id === id)
            if (job?.total) onProgress(Math.min(100, Math.round((job.loaded / job.total) * 100)))
          })
        }
        return queue.fetchArrayBuffer({ id, url: file, label, kind: 'j2me' })
          .then((buffer) => {
            try { onProgress?.(100) } catch (_) {}
            // The runtime now owns the bytes; the stored copy can go.
            queue.ack(id).catch(() => {})
            return buffer
          })
          .finally(() => { if (off) off() })
      },
    }
    window.__XIAOCHAO_DOWNLOADS__ = bridge
    // java/classes.jar (2.3MB) is the biggest download of a launch, and bld/main-all.js only requests it once every
    // script before it has run. Start it now so it downloads alongside the scripts; main-all.js's load() takes it.
    const classesId = 'runtime:j2me:java/classes.jar'
    // The runtime's own download bar is the only progress a player sees inside the phone screen; keep it moving while
    // the two-megabyte classes jar arrives, not only after the game jar starts.
    const offClasses = queue.subscribe((jobs) => {
      const job = jobs.find((item) => item.id === classesId)
      const bar = document.getElementById('download-bar')
      if (job?.total && bar) bar.value = Math.min(100, Math.round((job.loaded / job.total) * 100))
    })
    const classes = queue.fetchArrayBuffer({ id: classesId, url: '/java/classes.jar', label: '模拟器核心组件', kind: 'j2me' })
    classes.then(() => queue.ack(classesId)).catch(() => {})
    classes.finally(offClasses).catch(() => {})
    classes.catch(() => {}) // an unused or failed prefetch is not an error; load() retries a failed one
    window.__XIAOCHAO_PREFETCH__ = { 'java/classes.jar': classes }
    ;(async () => {
      try {
        const ensureActive = () => {
          if (!alive || !session.active) throw new Error('运行时已退出')
        }
        await Promise.all(styles.map((src) => loadStyle(src, session)))
        window.__XIAOCHAO_SERVICE_ORIGIN__ = serviceOrigin()
        await loadClassicInOrder(scripts, session, (done, total) => {
          if (alive) setProgress({ done, total })
        })
        ensureActive()
        if (window.TouchLayout?.forGame && window.config?.gameId) {
          window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__ = window.TouchLayout.forGame(window.config.gameId)
        }
        ensureActive()
        const overlayRoot = document.querySelector('.runtime-overlay-root')
        ;[
          window.__XIAOCHAO_PANEL_MOUNT__,
          window.__XIAOCHAO_BTROOM_MOUNT__,
          window.__XIAOCHAO_FILES_MOUNT__,
          window.__XIAOCHAO_FEEDBACK_MOUNT__,
          window.__XIAOCHAO_DEBUG_NATIVE_MOUNT__,
        ].forEach((mount) => {
          ensureActive()
          mount?.(overlayRoot)
        })
        const mountOverlay = window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__
        ;['gear', 'panel', 'btroom', 'files', 'fb-toast', 'fps-hud', 'drawlog-btn'].forEach((id) => {
          ensureActive()
          const node = document.getElementById(id)
          if (node && mountOverlay) mountOverlay(node)
        })
        ensureActive()
        applyRuntimeSettings()
        ensureActive()
        window.ScreenSetup?.setOrientation?.(window.config?.orientation)
        window.ScreenSetup?.refit?.()
        ensureActive()
        window.__XIAOCHAO_RUNTIME_EXTRAS_INIT__?.()
        ensureActive()
        window.__XIAOCHAO_KEYMAP_BOOT__?.()
        ensureActive()
        window.__XIAOCHAO_REQUEST_EXIT = requestExit
        window.showExitScreen = requestExit
        ensureActive()
        // One explicit start entry point; the browser's own load event calls the same function. A runtime
        // bundle from an older cache does not define it, which would otherwise leave the splash screen up.
        if (typeof window.__XIAOCHAO_START_RUNTIME__ !== 'function') {
          throw new Error('运行时未提供启动入口，请重新加载。')
        }
        window.__XIAOCHAO_START_RUNTIME__()
        ensureActive()
        callbacks.current.onReady?.()
        setLoading(false)
      } catch (e) {
        if (alive && session.active) {
          // A cancel from the download tray is the player's choice, not a runtime error worth reporting.
          if (e?.code !== 'cancelled') reportError(e, { kind: 'runtime', context: 'j2me:startup' })
          session.invalidate()
          cleanupRuntimeArtifacts()
          setLoading(false)
          setError(e?.code === 'cancelled' ? '下载已取消，请重新加载。' : readable(e, '模拟器无法启动，请重新加载。'))
        }
      }
    })()
    return () => {
      alive = false
      session.invalidate()
      // The queue keeps its chunks for a later resume; leaving the game does not throw them away.
      delete window.__XIAOCHAO_PREFETCH__
      if (window.__XIAOCHAO_DOWNLOADS__ === bridge) delete window.__XIAOCHAO_DOWNLOADS__
      try { window.myflushAll && window.myflushAll() } catch (_) {}
      try { window.__XIAOCHAO_J2ME_CTX && window.__XIAOCHAO_J2ME_CTX.runtime.stop() } catch (_) {}
      document.body.classList.remove('runtime-active')
      window.__XIAOCHAO_RUNTIME__ = false
      window.__XIAOCHAO_RUNTIME_JAR = ''
      window.__XIAOCHAO_REQUEST_EXIT = null
      window.__XIAOCHAO_J2ME_CTX = null
      if (window.__XIAOCHAO_RUNTIME_SESSION__ === session) delete window.__XIAOCHAO_RUNTIME_SESSION__
      cleanupRuntimeArtifacts()
    }
    // Only a different game restarts the runtime (and then it is refused: one game per runtime frame).
  }, [game.file, game.local])
  // A failed boot has already removed the runtime stylesheets: the phone markup would show as raw text.
  return <div ref={hostAnchor} className="runtime-view">{loading && !error ? <RuntimeLoading label={progress ? `正在加载模拟器（${progress.done}/${progress.total}）…` : undefined} /> : null}{error ? <RuntimeFailure message={error} /> : <PhoneMarkup />}</div>
}
