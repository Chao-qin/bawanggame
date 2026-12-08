import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ActionSheet } from 'antd-mobile'
import { clampScale, effectiveOpacity, SCALE_RANGE } from './keypad-prefs.js'
import { useNativeBack } from '../native-back.js'
import { clampMove, HANDLE, handlePlace, ownPlace, scaledBox } from './keypad-place.js'
import { observeResize } from './observe-resize.js'
import { useActionSheetKeys } from '../components/use-action-sheet-keys.js'

// Asks the player to open its 设置 sheet on a tab ('keypad' 键盘, 'mapping' 按键映射); Player in App.jsx listens.
export const RUNTIME_SHEET_EVENT = 'xiaochao:runtimesheet'
const OPACITY_STEPS = [0.4, 0.6, 0.8, 1]
const DRAG_THRESHOLD = 6
const without = (object, key) => Object.fromEntries(Object.entries(object || {}).filter(([name]) => name !== key))

function KeypadMenu({ anchor, prefs, family, update, onClose, scale, onScale, onReset }) {
  useNativeBack(true, onClose, { escape: true })
  useActionSheetKeys({
    open: true,
    popupClass: 'keypadActionSheet',
    label: '键盘菜单',
    actions: [
      { role: 'menuitem' },
      { role: 'menuitem' },
      { role: 'menuitem' },
      { role: 'menuitem' },
      { role: 'menuitem' },
    ],
    initialIndex: 0,
    onClose,
  })
  // An action that opens the settings sheet passes the focus on; anything else gives it back to the game.
  const openingSheet = useRef(false)
  useEffect(() => {
    // Back to what it was opened from, or to the game, which reads keys only while it has the focus.
    return () => {
      if (openingSheet.current) return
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
    openingSheet.current = true
    onClose()
    window.dispatchEvent(new CustomEvent(RUNTIME_SHEET_EVENT, { detail: { name } }))
  }
  const container = anchor?.closest('.player')?.querySelector('.runtime-overlay-root') || document.body
  return <ActionSheet
    visible
    getContainer={container}
    popupClassName="keypadActionSheet"
    extra={<div className="keypadMenuExtra">
      <p className="keypadMenuHint">按住键盘上方的拖动键，可移到屏幕任何位置</p>
      <div className="keypadMenuRow">
        <span>大小</span>
        <button type="button" aria-label="缩小键盘" disabled={scale <= SCALE_RANGE.min} onClick={() => onScale(scale - SCALE_RANGE.step)}>−</button>
        <output aria-live="polite">{Math.round(scale * 100)}%</output>
        <button type="button" aria-label="放大键盘" disabled={scale >= SCALE_RANGE.max} onClick={() => onScale(scale + SCALE_RANGE.step)}>+</button>
      </div>
      <div className="keypadMenuRow">
        <span>透明度</span>
        <button type="button" aria-label="更透明" disabled={opacity <= OPACITY_STEPS[0]} onClick={() => stepOpacity(-1)}>−</button>
        <output aria-live="polite">{Math.round(opacity * 100)}%</output>
        <button type="button" aria-label="更不透明" disabled={opacity >= 1} onClick={() => stepOpacity(1)}>+</button>
      </div>
    </div>}
    actions={[
      { key: 'reset', text: '恢复这个键盘的位置和大小', onClick: onReset },
      { key: 'dock', text: '固定到布局中（取消浮空）', onClick: () => { onClose(); update({ placement: 'docked' }) } },
      { key: 'hide', text: '隐藏键盘', onClick: () => { onClose(); update({ visible: false }) } },
      { key: 'keypad', text: '更多键盘设置…', onClick: () => openSheet('keypad') },
      { key: 'mapping', text: '按键映射…', onClick: () => openSheet('mapping') },
    ]}
    cancelText="取消"
    closeOnMaskClick
    onClose={onClose}
    onMaskClick={onClose}
  />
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

function FloatingPiece({ family, piece, part, ratio, keys = EMPTY, corner = false, prefs, update, classes, opacity, control, children }) {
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
  const scale = prefs.scales?.[piece] ?? prefs.scale
  const { area } = geometry
  const own = ownPlace(part, ratio, geometry.layer, geometry.inset, corner)
  const box = scaledBox(own, scale, part, corner)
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
    style={{ left: box.left, top: box.top, width: own.width, height: own.height, translate: `${move[0]}px ${move[1]}px`, scale: String(scale) }}>
    {/* The keys are translucent, the handle is not. */}
    <div className="keypadFloatKeys" style={opacity == null ? undefined : { opacity }}>{children}</div>
  </div>
  {/* Beside the piece, above every piece: another one dragged over it must not cover its handle. */}
  <button ref={handleRef} type="button" className="keypadPieceHandle" aria-label="键盘菜单（按住拖动）" aria-haspopup="menu" aria-expanded={menuOpen}
    data-keypad-piece={piece} style={handle}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onClick={onClick}>
    <span aria-hidden="true" />
  </button>
  {menuOpen && <KeypadMenu anchor={handleRef.current} prefs={prefs} family={family} update={update} onClose={closeMenu}
    scale={scale} onScale={(value) => update({ scales: { ...prefs.scales, [piece]: clampScale(value) } })}
    onReset={() => update({ offsets: without(prefs.offsets, piece), scales: without(prefs.scales, piece) })} />}
  </>, layer)
}
