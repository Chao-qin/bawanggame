import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reportError } from '../error-reporting.js'
import { before, RUNTIME_NAMES } from '../names.js'
import { readable } from '../readable.js'
import { createRuntimeSession, loadClassic } from './loadScript.js'
import { flashFontOptions } from './flash-fonts.js'
import { observeResize } from './observe-resize.js'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import { get as getLocalFlash } from '../localFlash.js'
import { FlashKeypad } from './FlashKeypad.jsx'
import { FrameSyncPanel } from './FrameSyncPanel.jsx'
import { useFlashSync } from './useFlashSync.js'
import { useKeypadPrefs, useViewportOrientation } from './RuntimeKeypad.jsx'
import { effectiveLayout, effectiveOpacity, effectivePlacement } from './keypad-prefs.js'
import { flashDisplayBox } from './display-host.js'
import { useRuntimeHost } from './use-runtime-host.js'
import { createControllerInputBridge } from './input-host.js'
import { clearBlobSaveArea, localFlashName } from './flash-saves.js'
import { IME_BLUR_COOLDOWN_MS, IME_TAP_WINDOW_MS, shouldBlurImeFocus, tapAllowsIme } from './flash-ime.js'
import { keyOfCode } from '../keyboard/native-keys.js'
import { INPUT_ENGINE_URL, screenKeypad } from '../keyboard/system.js'

// Ruffle tears a movie down when its element leaves the document. An exit while the movie is still loading removes
// the element before Ruffle has created the movie, which then starts — and plays its sound — in the detached element.
// Silence it, then attach and detach the element once more so Ruffle destroys it.
function destroyDetachedPlayer(element) {
  try {
    const api = element.ruffle?.()
    api?.suspend?.()
    if (api) api.volume = 0
  } catch {}
  if (element.isConnected) return
  element.style.display = 'none'
  document.body.appendChild(element)
  element.remove()
}

// The player's own failure and advice layers name it and link to its site: never shown. A failure is told to the game's
// page instead, which says it in its own words.
const PLAYER_LAYERS = '#panic, #panic-details-modal, #message-overlay, #hardware-acceleration-modal, #clipboard-modal'

function watchFailures(element, onFailure) {
  const root = element.shadowRoot
  if (!root) return null
  const style = document.createElement('style')
  style.textContent = `:is(${PLAYER_LAYERS}) { display: none !important; }`
  root.append(style)
  const observer = new MutationObserver(() => {
    const panic = root.querySelector('#panic')
    if (!panic) return
    observer.disconnect()
    const details = root.querySelector('#panic-details-content textarea')?.value || panic.textContent
    onFailure(details.replace(/\s+/g, ' ').trim().slice(0, 800))
  })
  observer.observe(root, { childList: true, subtree: true })
  return observer
}

// Ruffle focuses its hidden `#virtual-keyboard` input whenever the movie asks for text input, and the
// system IME follows that focus. A gamepad press or an on-screen key reaches the movie as a keyboard
// event, which some games treat as text input, so the IME opens mid-game. The input is declared
// `inputmode="none"` and only allows the IME after a real tap on the picture; a focus that did not
// follow one is also handed back to the player (the Android IME reads the mode when focus arrives).
function guardVirtualKeyboard(player, covered) {
  const root = player?.shadowRoot
  const keyboard = () => root?.querySelector('#virtual-keyboard')
  if (!root || !keyboard() || root.__xiaochaoKeyboardGuard) return
  root.__xiaochaoKeyboardGuard = true
  let pointerAt = null
  let blurredAt = null
  let blurredForTapAt = null
  let restoreTimer = 0
  // Ruffle may replace the element while loading, so always reach for the current one.
  const allowIme = (on) => keyboard()?.setAttribute('inputmode', on ? 'text' : 'none')
  allowIme(false)
  const onFocusOut = (event) => {
    if (event.target !== keyboard()) return
    allowIme(false)
    // A tap that focused the player can blur a text field it was typing in. Only that blur is the one
    // the re-requested focus may re-arm; a later key-derived focus must still be handed back.
    if (tapAllowsIme({ covered: covered?.current, pointerAt, now: performance.now() })) blurredForTapAt = performance.now()
  }
  const onPointerDown = () => {
    pointerAt = performance.now()
    allowIme(true)
    // A tap that was not for a text field must not keep the IME allowed for the next key.
    clearTimeout(restoreTimer)
    restoreTimer = setTimeout(() => { if (root.activeElement !== keyboard()) allowIme(false) }, IME_TAP_WINDOW_MS)
  }
  const onFocusIn = (event) => {
    if (event.target !== keyboard()) return
    const now = performance.now()
    if (!shouldBlurImeFocus({ covered: covered?.current, pointerAt, blurredAt, now })) {
      // The player's own pointerdown focus blurs the input and its focusout clears the mode; the movie
      // then asks for it again. Re-assert text input only for that immediate re-request, not for a key
      // that arrives later in the tap window.
      if (blurredForTapAt != null && now - blurredForTapAt < IME_BLUR_COOLDOWN_MS && tapAllowsIme({ covered: covered?.current, pointerAt, now })) {
        allowIme(true)
        blurredForTapAt = null
      }
      return
    }
    blurredAt = now
    keyboard()?.blur()
    player.focus({ preventScroll: true })
  }
  root.addEventListener('focusout', onFocusOut, true)
  player.addEventListener('pointerdown', onPointerDown, true)
  root.addEventListener('focusin', onFocusIn, true)
  // The player can leave while the tap window is still open; the timer must not outlive it.
  root.__xiaochaoKeyboardGuardCleanup = () => {
    clearTimeout(restoreTimer)
    root.removeEventListener('focusout', onFocusOut, true)
    player.removeEventListener('pointerdown', onPointerDown, true)
    root.removeEventListener('focusin', onFocusIn, true)
  }
}

/** `covered`: a sheet or question is open over the game and has the keyboard. `screenPlace`: the 画面方案 (screen-place.js). */
export function FlashPlayer({ game, covered, screenPlace, onCleanupReady, onExit }) {
  const hostRef = useRef(null)
  const keypadInput = useRef(null)
  if (!keypadInput.current) keypadInput.current = createControllerInputBridge()
  const sync = useFlashSync({ game })
  const syncActiveRef = useRef(false)
  syncActiveRef.current = sync.active
  const syncAttachRef = useRef(null)
  const syncDetachRef = useRef(null)
  syncAttachRef.current = sync.attachPlayer
  syncDetachRef.current = sync.detachPlayer
  const runtimeHost = useRuntimeHost({ runtime: 'flash', game, containerRef: hostRef, input: keypadInput.current, autoDisplay: false })
  const [playerElement, setPlayerElement] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [canReturn, setCanReturn] = useState(false)
  const [movie, setMovie] = useState(null)
  const [keypadPrefs, updateKeypadPrefs] = useKeypadPrefs('flash')
  // Read by the virtual-keyboard guard, which outlives one render.
  const coveredRef = useRef(covered)
  coveredRef.current = covered
  const layout = effectiveLayout(keypadPrefs, useViewportOrientation())

  // The app body carries the layout while Flash plays, so the toolbar and stage follow the same rule as the phone
  // runtimes (mobile-ui.css); the lobby gets its body back on exit.
  useLayoutEffect(() => {
    document.body.dataset.orientation = layout
    return () => { delete document.body.dataset.orientation }
  }, [layout])

  // Size the player to the movie inside its host (whole picture / width / height, then the 画面方案), and again whenever
  // the host changes size (keypad shown or hidden, rotation, fullscreen).
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host || !playerElement) return undefined
    const place = () => {
      const rect = host.getBoundingClientRect()
      const box = flashDisplayBox(keypadPrefs.fit, rect, movie, screenPlace)
      const style = playerElement.style
      if (!box) {
        Object.assign(style, { left: '0px', top: '0px', width: '100%', height: '100%' })
        runtimeHost.current?.setDisplay({ left: 0, top: 0, width: rect.width, height: rect.height, container: { width: rect.width, height: rect.height } })
        return
      }
      Object.assign(style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
      runtimeHost.current?.setDisplay({ ...box, container: { width: rect.width, height: rect.height }, content: movie ? { width: movie.width, height: movie.height } : undefined })
    }
    place()
    return observeResize(host, place, { win: window })
  }, [playerElement, movie, keypadPrefs.fit, screenPlace, runtimeHost])

  useEffect(() => {
    setLoading(true)
    setError('')
    let alive = true
    let player = null
    let cleaned = false
    let input = null
    let failures = null
    let syncAttached = false
    const session = createRuntimeSession()
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      alive = false
      session.invalidate()
      // Release anything a keypad still holds before the controller goes away; the bridge is reused by the next game.
      keypadInput.current?.flush?.()
      resetInput()
      failures?.disconnect()
      if (syncAttached) {
        syncAttached = false
        syncDetachRef.current?.(player)
      }
      player?.shadowRoot?.__xiaochaoKeyboardGuardCleanup?.()
      player?.remove()
      player = null
    }
    function resetInput() {
      if (input && window.__XIAOCHAO_INPUT_CONTROLLER__ === input) delete window.__XIAOCHAO_INPUT_CONTROLLER__
      input?.destroy()
      input = null
      if (window.__XIAOCHAO_INPUT_RESET__ === resetInput) delete window.__XIAOCHAO_INPUT_RESET__
    }
    onCleanupReady?.(cleanup)
    const fail = (cause) => {
      if (!alive) return
      reportError(cause, { kind: 'runtime', context: 'flash:startup' })
      cleanup()
      setPlayerElement(null)
      setLoading(false)
      setError(readable(cause, '游戏无法运行：可能是网络断开，或游戏文件已损坏。'))
      setCanReturn(cause?.code === 'missing_record')
    }
    const ensureActive = () => {
      if (!alive || !session.active) throw new Error('运行时已退出')
    }

    ;(async () => {
      try {
        window.RufflePlayer = window.RufflePlayer || {}
        window.RufflePlayer.config = {
          ...window.RufflePlayer.config,
          // 不覆盖 backgroundColor：舞台用 SWF 自带的背景色，否则白底动画上的黑色内容会看不见。
          scale: 'showAll',
          letterbox: 'on',
          // Many games set stage.scaleMode = noScale (and their own alignment) at start: Ruffle then draws them at
          // 1:1 in the middle of the element and a small screen crops every side. The element is already sized to the
          // movie, so the picture is shown whole whatever the movie asks for. The forced alignment is `salign`'s
          // default, the centre (Ruffle has no `align` option).
          forceScale: true,
          forceAlign: true,
          // 播放器自带的启动标志和右键菜单会露出播放器的名字。
          splashScreen: false,
          // Canvas rendering keeps the picture readable for shared control; the WebGL surface is not reliably readable
          // after a frame is composited.
          preferredRenderer: 'canvas',
          contextMenu: 'off',
          // Apply the same device font metrics to bundled and imported movies.
          ...flashFontOptions(),
        }
        if (!window.RufflePlayer.newest) await loadClassic('/ruffle/ruffle.js', session)
        ensureActive()
        const ruffle = window.RufflePlayer?.newest?.()
        if (!ruffle) throw new Error('播放器未初始化')

        player = ruffle.createPlayer()
        player.tabIndex = 0
        player.style.display = 'block'
        player.style.position = 'absolute'
        player.style.left = '0'
        player.style.top = '0'
        player.style.width = '100%'
        player.style.height = '100%'
        player.style.backgroundColor = 'transparent'
        hostRef.current?.appendChild(player)
        // load()'s own rejection, which knows more, comes first.
        failures = watchFailures(player, (details) => setTimeout(() => fail(new Error('web game player failed', { cause: details }))))
        setPlayerElement(player)
        guardVirtualKeyboard(player, coveredRef)
        player.addEventListener('pointerdown', () => player.focus({ preventScroll: true }))
        // The element from the event: cleanup clears `player`, and the event can still arrive after an exit.
        player.addEventListener('loadedmetadata', (event) => {
          if (!alive) return
          const metadata = event.currentTarget?.ruffle?.().metadata
          if (metadata?.width > 0 && metadata?.height > 0) setMovie({ width: metadata.width, height: metadata.height })
        })
        ensureActive()
        const loading = player
        if (game.local) {
          clearBlobSaveArea()
          const record = await getLocalFlash(game.file)
          const data = await record.data.arrayBuffer()
          ensureActive()
          // Play from data with a stable virtual movie URL. A blob: URL has a random id each launch, and Ruffle keys
          // the game's own shared objects by that URL: the game would start with a fresh, empty save area every time.
          await loading.ruffle().load({
            data, swfFileName: localFlashName(game.file), ...(syncActiveRef.current ? { xiaochaoSync: true } : {}),
          })
        } else {
          await loading.ruffle().load({
            url: '/flash/' + encodeURIComponent(game.file), ...(syncActiveRef.current ? { xiaochaoSync: true } : {}),
          })
        }
        if (!alive || !session.active) destroyDetachedPlayer(loading)
        ensureActive()
        // The on-screen keyboard, gamepads and remapped keyboard keys go through the shared input engine and reach the
        // game as keyboard keys; unbound keyboard keys reach Ruffle untouched.
        await loadClassic(INPUT_ENGINE_URL, session)
        ensureActive()
        const target = player
        const send = (code, type) => {
          // Ruffle drops keys while it has no focus; one that something else on the page holds is left alone.
          if (document.activeElement === document.body) target.focus({ preventScroll: true })
          target.dispatchEvent(new KeyboardEvent(type, { key: keyOfCode(code), code, bubbles: true, cancelable: true }))
        }
        input = window.InputMapping?.create({
          family: 'flash',
          gameId: 'flash:' + game.file,
          keyboard: true,
          gamepad: true,
          trustedOnly: true,
          repeat: false,
          sink: { press: (code) => send(code, 'keydown'), release: (code) => send(code, 'keyup') },
        }) || null
        if (input) {
          window.__XIAOCHAO_INPUT_CONTROLLER__ = input
          window.__XIAOCHAO_INPUT_RESET__ = resetInput
        }
        if (syncActiveRef.current) {
          // Wait for the SWF metadata (stage size and frame rate) before the deterministic loop starts.
          if (!player.ruffle?.()?.metadata) {
            await new Promise((resolve) => {
              let done = false
              const finish = () => {
                if (done) return
                done = true
                player?.removeEventListener('loadedmetadata', finish)
                resolve()
              }
              player?.addEventListener('loadedmetadata', finish)
              setTimeout(finish, 1500)
            })
          }
          ensureActive()
          const metadata = player.ruffle?.()?.metadata
          syncAttachRef.current?.(player, metadata?.frameRate || 24)
          syncAttached = true
        }
        setLoading(false)
      } catch (cause) {
        if (session.active) fail(cause)
      }
    })()

    return () => {
      cleanup()
    }
  }, [game.file, game.local, onCleanupReady, sync.active, sync.epoch])

  // Ruffle reads the keyboard only while it has the focus. It takes none until its own splash is gone, some time after the
  // movie has loaded: asked until it does, unless something else on the page has it.
  // A sheet that has just closed leaves it on the toolbar button that opened it, which hands it on as well.
  const wasCovered = useRef(false)
  useEffect(() => {
    const closed = wasCovered.current && !covered
    wasCovered.current = covered
    if (loading || covered || !playerElement) return undefined
    let frame = 0
    const ask = () => {
      guardVirtualKeyboard(playerElement, coveredRef)
      const active = document.activeElement
      if (active && active !== document.body && active !== playerElement && !active.closest('[hidden], .adm-popup')
        && !(closed && active.closest('.runtimeToolbar [aria-haspopup]'))) return
      playerElement.focus({ preventScroll: true })
      if (document.activeElement !== playerElement) frame = requestAnimationFrame(ask)
    }
    ask()
    return () => cancelAnimationFrame(frame)
  }, [loading, covered, playerElement])

  // The same stage contract as the phone runtimes: docked keys take their own space (under the screen in portrait, the
  // side columns in landscape) and the screen fits the rest; floating keys sit over a full-stage screen.
  const placement = effectivePlacement(keypadPrefs, 'flash')
  const halves = keypadPrefs.visible && placement === 'docked' && screenKeypad(keypadPrefs.style)?.split === true
  return <div className="runtime-view flashRuntimeView" data-orientation={layout} data-halves={halves} data-keypad-style={keypadPrefs.style}
    // A press beside the picture takes the focus from the game. Not one in what is only rendered here (the keypad's menu).
    onClick={(event) => { if (event.currentTarget.contains(event.target)) playerElement?.focus({ preventScroll: true }) }}>
    {loading && !error ? <RuntimeLoading label="正在启动游戏…" /> : null}
    {error ? <RuntimeFailure message={error} onAction={canReturn ? onExit : undefined} actionLabel={canReturn ? before('返回', RUNTIME_NAMES.flash) : undefined} /> : null}
    <div ref={hostRef} className="flashRuffleHost" />
    {playerElement && !error && <FrameSyncPanel game={game} sync={sync} />}
    <FlashKeypad input={keypadInput.current} target={playerElement} visible={keypadPrefs.visible} layout={layout}
      opacity={effectiveOpacity(keypadPrefs, 'flash')} prefs={keypadPrefs} update={updateKeypadPrefs} />
  </div>
}
