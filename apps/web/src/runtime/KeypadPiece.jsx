import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clampScale, DEFAULT_PLACE, effectiveOpacity, SCALE_RANGE } from './keypad-prefs.js'
import { useNativeBack } from '../native-back.js'
import { clampMove, HANDLE, handlePlace, ownPlace, scaledBox } from './keypad-place.js'
import { observeResize } from './observe-resize.js'

// Asks the player to open its 设置 sheet on a tab ('keypad' 键盘, 'mapping' 按键映射); Player in App.jsx listens.
export const RUNTIME_SHEET_EVENT = 'xiaochao:runtimesheet'
const OPACITY_STEPS = [0.4, 0.6, 0.8, 1]
const DRAG_THRESHOLD = 6

// The app's laid-out viewport (responsive.js), which stays right while orientation.js turns the page.
function viewportSize() {
  const style = getComputedStyle(document.documentElement)
  return {
    width: parseFloat(style.getPropertyValue('--viewport-width')) || window.innerWidth,
    height: parseFloat(style.getPropertyValue('--viewport-height')) || window.innerHeight,
  }
}

// A menu's own keys: the arrows move in it, Tab leaves it.
function menuKeys(event, onClose) {
  const items = [...event.currentTarget.querySelectorAll('button:not(:disabled)')]
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (event.key === 'Tab') onClose()
  else if (step) items[(items.indexOf(document.activeElement) + step + items.length) % items.length]?.focus()
  else return
  event.preventDefault()
}

function KeypadMenu({ anchor, prefs, family, update, onClose }) {
  const menuRef = useRef(null)
  const [position, setPosition] = useState(null)
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!anchor || !menu) return
    const rect = anchor.getBoundingClientRect()
    const viewport = viewportSize()
    const width = menu.offsetWidth
    const height = menu.offsetHeight
    const inside = (value, size, limit) => Math.max(8, Math.min(value, limit - size - 8))
    let left = inside(rect.right - width, width, viewport.width)
    let top = rect.bottom + 6
    // Above when there is no room below; beside the handle, never over it, when there is none there either.
    if (top + height > viewport.height - 8) top = rect.top - height - 6
    if (top < 8) {
      top = inside(rect.top, height, viewport.height)
      left = rect.left - width - 6 >= 8 ? rect.left - width - 6 : inside(rect.right + 6, width, viewport.width)
    }
    setPosition({ left, top })
  }, [anchor])
  useEffect(() => {
    const onDown = (event) => {
      if (menuRef.current?.contains(event.target) || anchor?.contains(event.target)) return
      onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [anchor, onClose])
  useNativeBack(true, onClose, { escape: true })
  // Once it has its place: it cannot take the focus before it is shown.
  useEffect(() => { if (position) menuRef.current.focus({ preventScroll: true }) }, [position])
  useEffect(() => {
    // Back to what it was opened from, or to the game, which reads keys only while it has the focus.
    return () => {
      const active = document.activeElement
      if (active && active !== document.body && !active.closest('.keypadMenu')) return
      (document.querySelector('.player ruffle-player') || anchor)?.focus({ preventScroll: true })
    }
  }, [anchor])

  const opacity = effectiveOpacity(prefs, family)
  const stepOpacity = (direction) => {
    const index = OPACITY_STEPS.findIndex((value) => value >= opacity - 0.01)
    const next = OPACITY_STEPS[Math.min(OPACITY_STEPS.length - 1, Math.max(0, (index < 0 ? OPACITY_STEPS.length - 1 : index) + direction))]
    update({ opacity: String(next) })
  }
  const openSheet = (name) => {
    onClose()
    window.dispatchEvent(new CustomEvent(RUNTIME_SHEET_EVENT, { detail: { name } }))
  }
  const container = anchor?.closest('.player')?.querySelector('.runtime-overlay-root') || document.body
  return createPortal(<div ref={menuRef} className="keypadMenu" role="menu" aria-label="键盘菜单" tabIndex={-1} onKeyDown={(event) => menuKeys(event, onClose)}
    style={position ? { left: position.left, top: position.top } : { visibility: 'hidden' }}
    onPointerDown={(event) => event.stopPropagation()}>
    <p className="keypadMenuHint">按住键盘上方的拖动键，可移到屏幕任何位置</p>
    <div className="keypadMenuRow">
      <span>大小</span>
      <button type="button" aria-label="缩小键盘" disabled={prefs.scale <= SCALE_RANGE.min} onClick={() => update({ scale: clampScale(prefs.scale - SCALE_RANGE.step) })}>−</button>
      <output aria-live="polite">{Math.round(prefs.scale * 100)}%</output>
      <button type="button" aria-label="放大键盘" disabled={prefs.scale >= SCALE_RANGE.max} onClick={() => update({ scale: clampScale(prefs.scale + SCALE_RANGE.step) })}>+</button>
    </div>
    <div className="keypadMenuRow">
      <span>透明度</span>
      <button type="button" aria-label="更透明" disabled={opacity <= OPACITY_STEPS[0]} onClick={() => stepOpacity(-1)}>−</button>
      <output aria-live="polite">{Math.round(opacity * 100)}%</output>
      <button type="button" aria-label="更不透明" disabled={opacity >= 1} onClick={() => stepOpacity(1)}>+</button>
    </div>
    <button type="button" role="menuitem" className="keypadMenuItem" onClick={() => update(DEFAULT_PLACE)}>恢复默认位置和大小</button>
    <button type="button" role="menuitem" className="keypadMenuItem" onClick={() => { onClose(); update({ placement: 'docked' }) }}>固定到布局中（取消浮空）</button>
    <button type="button" role="menuitem" className="keypadMenuItem" onClick={() => { onClose(); update({ visible: false }) }}>隐藏键盘</button>
    <button type="button" role="menuitem" className="keypadMenuItem" onClick={() => openSheet('keypad')}>更多键盘设置…</button>
    <button type="button" role="menuitem" className="keypadMenuItem" onClick={() => openSheet('mapping')}>按键映射…</button>
  </div>, container)
}

/**
 * One piece of an on-screen keypad (the whole keypad in portrait, one side half in landscape). Docked, it is a plain box
 * laid out by the runtime stylesheet. Floating, it is drawn in the player's keypad layer, over the whole screen, in a box
 * exactly as large as its keys (`ratio`): its handle drags it anywhere and opens the keypad menu on a tap. The position is
 * kept per piece as a fraction of the stage, so it survives rotation and a different screen size.
 */
export function KeypadPiece({ floating, ...props }) {
  if (floating) return <FloatingPiece {...props} />
  const { classes, part, control, opacity, children } = props
  return <div className={`${classes.base} ${classes[part]}`} style={opacity == null ? undefined : { opacity }} data-runtime-control={control}>{children}</div>
}

const EMPTY = Object.freeze([])
// The handles on screen: one piece's must not cover another's.
const handles = new Map()

function useLayerGeometry(layer) {
  const [geometry, setGeometry] = useState(null)
  useLayoutEffect(() => {
    if (!layer) return undefined
    const player = layer.parentElement
    const stage = player.querySelector('.playerStage')
    const toolbar = player.querySelector('.runtimeToolbar')
    const sync = () => {
      const bounds = layer.getBoundingClientRect()
      const boxOf = (node) => {
        const rect = node.getBoundingClientRect()
        return { left: rect.left - bounds.left, top: rect.top - bounds.top, width: rect.width, height: rect.height }
      }
      // The layer's padding keeps clear of the safe areas (runtime-keypad.css).
      const style = getComputedStyle(layer)
      const inset = Object.fromEntries(['left', 'right', 'top', 'bottom'].map((side) => [side, parseFloat(style.getPropertyValue(`padding-${side}`)) || 0]))
      const area = boxOf(stage)
      const left = Math.max(area.left, inset.left)
      const top = Math.max(area.top, inset.top)
      setGeometry({
        layer: { width: bounds.width, height: bounds.height }, inset, area,
        clear: { left, top, width: Math.min(area.left + area.width, bounds.width - inset.right) - left, height: Math.min(area.top + area.height, bounds.height - inset.bottom) - top },
        blocked: [...toolbar.classList].includes('runtimeToolbarCollapsed') ? [boxOf(toolbar.querySelector('.runtimeToolbarToggle'))] : [boxOf(toolbar)],
      })
    }
    sync()
    const disconnect = observeResize([layer, stage, toolbar], sync, { win: window })
    // A turned screen can move the safe areas without resizing anything.
    const events = ['xiaochao:viewportchange', 'resize', 'fullscreenchange']
    for (const type of events) window.addEventListener(type, sync)
    return () => {
      disconnect()
      for (const type of events) window.removeEventListener(type, sync)
    }
  }, [layer])
  return geometry
}

function FloatingPiece({ family, piece, part, ratio, keys = EMPTY, prefs, update, classes, opacity, control, children }) {
  const handleRef = useRef(null)
  const drag = useRef(null)
  const dragged = useRef(-Infinity)
  const [layer, setLayer] = useState(null)
  const [dragMove, setDragMove] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const geometry = useLayerGeometry(layer)

  useLayoutEffect(() => setLayer(document.querySelector('.player > .keypadLayer')), [])
  useEffect(() => () => { handles.delete(piece) }, [piece])
  if (!layer || !geometry) return null

  const saved = prefs.offsets[piece] || [0, 0]
  const { area } = geometry
  const own = ownPlace(part, ratio, geometry.layer, geometry.inset)
  const box = scaledBox(own, prefs.scale, part)
  const move = clampMove(dragMove || [saved[0] * area.width, saved[1] * area.height], box, area, keys)
  const others = [...handles].filter(([id]) => id !== piece).map(([, rect]) => rect)
  const handle = handlePlace(move, box, geometry.clear, [...geometry.blocked, ...others])
  handles.set(piece, { ...handle, width: HANDLE.width, height: HANDLE.height })

  const onPointerDown = (event) => {
    if (drag.current) return
    event.preventDefault()
    event.stopPropagation()
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from: move, moved: false }
    try { handleRef.current.setPointerCapture(event.pointerId) } catch {}
  }
  const onPointerMove = (event) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const dx = event.clientX - state.x
    const dy = event.clientY - state.y
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
    state.moved = true
    state.last = clampMove([state.from[0] + dx, state.from[1] + dy], box, area, keys)
    setDragMove(state.last)
  }
  const onPointerUp = (event) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    drag.current = null
    if (!state.moved) return
    dragged.current = event.timeStamp
    setMenuOpen(false)
    setDragMove(null)
    update({ offsets: { ...prefs.offsets, [piece]: [state.last[0] / area.width, state.last[1] / area.height] } })
  }
  // On the click, not on the way up: the click of that tap would land on the menu that has just opened. A mouse also
  // clicks at the end of a drag.
  const onClick = (event) => {
    if (event.detail && event.timeStamp - dragged.current < 100) return
    setMenuOpen((open) => !open)
  }
  const onPointerCancel = () => {
    drag.current = null
    setDragMove(null)
  }

  return createPortal(<>
  <div className={`${classes.base} keypadFloat`} data-part={part} data-keypad-piece={piece} data-dragging={Boolean(dragMove) || undefined} data-runtime-control={control}
    style={{ left: box.left, top: box.top, width: own.width, height: own.height, translate: `${move[0]}px ${move[1]}px`, scale: String(prefs.scale) }}>
    {/* The keys are translucent, the handle is not. */}
    <div className="keypadFloatKeys" style={opacity == null ? undefined : { opacity }}>{children}</div>
  </div>
  {/* Beside the piece, above every piece: another one dragged over it must not cover its handle. */}
  <button ref={handleRef} type="button" className="keypadPieceHandle" aria-label="键盘菜单（按住拖动）" aria-haspopup="menu" aria-expanded={menuOpen}
    data-keypad-piece={piece} style={handle}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onClick={onClick}>
    <span aria-hidden="true" />
  </button>
  {menuOpen && <KeypadMenu anchor={handleRef.current} prefs={prefs} family={family} update={update} onClose={closeMenu} />}
  </>, layer)
}
