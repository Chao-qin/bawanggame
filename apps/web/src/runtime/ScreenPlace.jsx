import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Segmented, Slider } from 'antd-mobile'
import { useConfirm } from '../components/use-confirm.js'
import { before } from '../names.js'
import { useNativeBack } from '../native-back.js'
import { KEYBOARD_FAMILIES } from '../keyboard/system.js'
import { observeResize } from './observe-resize.js'
import { clampZoom, DEFAULT_SCREEN_PLACE, forgetGamePlace, isDefaultPlace, readScreenPlace, SCREEN_PLACE_EVENT, writeScreenPlace, ZOOM_RANGE } from './screen-place.js'
import './screen-place.css'

const SAVE_FAILED = '画面方案没有保存：浏览器存储不可用。'

/** The running game's 画面方案 (screen-place.js): its place, whose it is, and the changes to it. */
export function useScreenPlace(family, game) {
  const read = useCallback(() => readScreenPlace(family, game), [family, game])
  const [state, setState] = useState(read)
  const [error, setError] = useState('')
  useEffect(() => {
    const sync = () => setState(read())
    sync()
    window.addEventListener(SCREEN_PLACE_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(SCREEN_PLACE_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [read])
  const kept = (ok) => {
    setError(ok ? '' : SAVE_FAILED)
    return ok
  }
  return {
    ...state,
    error,
    save: (place) => kept(writeScreenPlace(family, game, { place, scope: state.scope })),
    setScope: (scope) => kept(scope === 'game' ? writeScreenPlace(family, game, { place: state.place, scope: 'game' }) : forgetGamePlace(family, game)),
  }
}

// After a size change the runtimes size their canvas again: J2ME's screen.js and MRP's fit listen for these.
function refitScreen() {
  window.dispatchEvent(new Event('resize'))
  window.dispatchEvent(new CustomEvent('xiaochao:viewportchange'))
  try { window.ScreenSetup?.refit?.() } catch {}
}

/** Puts the J2ME / MRP picture where the 画面方案 says: its size through body[data-screen-zoom] (the runtimes' fit),
 *  its place by moving it inside #display-container. MRP moves only the canvas, so its dialogs stay in the box. */
export function usePhoneScreenPlace(place, active) {
  const zoom = active ? place.zoom : 1
  const x = active ? place.x : 0
  const y = active ? place.y : 0
  useLayoutEffect(() => {
    const body = document.body
    body.dataset.screenZoom = String(zoom)
    if (zoom !== 1 || x || y) body.dataset.screenPlaced = 'true'
    else delete body.dataset.screenPlaced
    const frame = requestAnimationFrame(refitScreen)
    return () => {
      cancelAnimationFrame(frame)
      delete body.dataset.screenZoom
      delete body.dataset.screenPlaced
    }
  }, [zoom, x, y])
  useLayoutEffect(() => {
    // Looked up on every move: the elements are the runtime's, not this hook's.
    const picture = () => document.querySelector('.mrp-stage #canvas') || document.getElementById('display')
    const box = document.getElementById('display-container')
    if (!box) return undefined
    const move = () => {
      const node = picture()
      if (node) node.style.translate = x || y ? `${Math.round(x * box.clientWidth)}px ${Math.round(y * box.clientHeight)}px` : ''
    }
    move()
    const stop = observeResize(box, move, { win: window })
    return () => {
      stop()
      const node = picture()
      if (node) node.style.translate = ''
    }
  }, [x, y])
}

const ZOOM_STEP = 0.1
const percent = (zoom) => `${Math.round(zoom * 100)}%`

/**
 * 「调整画面」: over the stage while it is shown. One finger (or the mouse) drags the picture, two fingers or the wheel
 * zoom it; the bar zooms by steps, puts it back, and finishes. `onPreview` shows a place while it changes, `onSave`
 * keeps it. `box`: the element the picture fits in, which offsets are fractions of.
 */
export function ScreenAdjuster({ place, box, error, onPreview, onSave, onDone }) {
  const pointers = useRef(new Map())
  const gesture = useRef(null)
  // The place when the first finger went down: what a whole touch, however many fingers, is measured against.
  const pressed = useRef(null)
  const latest = useRef(place)
  latest.current = place
  // While a finger is down the bar fades and lets touches through, so it hides nothing of the picture being moved.
  const [moving, setMoving] = useState(false)
  useNativeBack(true, onDone, { escape: true })
  const size = () => {
    const rect = box()?.getBoundingClientRect()
    return rect?.width > 0 && rect?.height > 0 ? rect : { width: window.innerWidth, height: window.innerHeight }
  }
  const startGesture = () => {
    const points = [...pointers.current.values()]
    const [a, b] = points
    gesture.current = {
      place: latest.current,
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
      distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
    }
  }
  const preview = (next) => {
    latest.current = next
    onPreview(next)
  }
  const onPointerDown = (event) => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (!pointers.current.size) pressed.current = latest.current
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    startGesture()
    setMoving(true)
  }
  const onPointerMove = (event) => {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const points = [...pointers.current.values()]
    const start = gesture.current
    const { width, height } = size()
    const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length
    const cy = points.reduce((sum, point) => sum + point.y, 0) / points.length
    const [a, b] = points
    const zoom = b && start.distance > 0 ? clampZoom(start.place.zoom * Math.hypot(a.x - b.x, a.y - b.y) / start.distance) : start.place.zoom
    preview({ zoom, x: start.place.x + (cx - start.x) / width, y: start.place.y + (cy - start.y) / height })
  }
  const onPointerEnd = (event) => {
    if (!pointers.current.delete(event.pointerId)) return
    if (pointers.current.size) startGesture()
    else {
      gesture.current = null
      setMoving(false)
      // A tap that moved nothing keeps what is saved.
      if (latest.current !== pressed.current) onSave(latest.current)
    }
  }
  const zoomBy = (step) => onSave({ ...latest.current, zoom: clampZoom(latest.current.zoom + step) })
  // Not while fingers are down: their gesture would put back the size it started from.
  const onWheel = (event) => { if (!pointers.current.size) zoomBy(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP) }
  return <div className="screenAdjuster" role="dialog" aria-label="调整画面" data-moving={moving || undefined}>
    <div className="screenAdjusterSurface" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
      onWheel={onWheel} aria-hidden="true" />
    <div className="screenAdjusterBar" role="toolbar" aria-label="画面大小和位置">
      <span className="screenAdjusterHint">拖动移动画面，双指或滚轮缩放</span>
      {error && <span className="schemeError" role="alert">{error}</span>}
      <div className="screenAdjusterControls">
        <Button size="small" fill="outline" onClick={() => zoomBy(-ZOOM_STEP)} disabled={place.zoom <= ZOOM_RANGE.min} aria-label="缩小画面">－</Button>
        <output aria-live="polite">{percent(place.zoom)}</output>
        <Button size="small" fill="outline" onClick={() => zoomBy(ZOOM_STEP)} disabled={place.zoom >= ZOOM_RANGE.max} aria-label="放大画面">＋</Button>
        <Button size="small" fill="outline" onClick={() => onSave(DEFAULT_SCREEN_PLACE)} disabled={isDefaultPlace(place)}>还原</Button>
        <Button size="small" color="primary" onClick={onDone}>完成</Button>
      </div>
    </div>
  </div>
}

/** 设置 → 画面 → 画面方案: whose place it is, its size, and the way into 「调整画面」. */
export function ScreenPlaceFields({ family, screen, onAdjust, getContainer }) {
  const label = KEYBOARD_FAMILIES[family].runtimeLabel
  const { place, scope } = screen
  const confirm = useConfirm(true, getContainer)
  // The size while the slider is dragged: saved (and the runtimes refitted) once, when it is let go.
  const [sliding, setSliding] = useState(null)
  const zoom = sliding ?? place.zoom
  // Going back to the shared place drops this game's own, which cannot be brought back.
  const changeScope = async (next) => {
    if (next === 'all' && !isDefaultPlace(place) && !(await confirm(`改用${before('所有', label)}的画面设置？本游戏单独调好的大小和位置会丢失。`, '改用'))) return
    screen.setScope(next)
  }
  return <section className="runtimeSheetSection screenPlaceFields">
    <h3>画面方案</h3>
    {screen.error && <p className="schemeError" role="alert">{screen.error}</p>}
    <Segmented block value={scope} onChange={changeScope}
      options={[{ label: '本游戏单独设置', value: 'game' }, { label: before('所有', label), value: 'all' }]} />
    <div className="runtimeSheetField">
      <div className="inputMappingStatus">画面大小 · {percent(zoom)}</div>
      <Slider min={ZOOM_RANGE.min * 100} max={ZOOM_RANGE.max * 100} step={ZOOM_RANGE.step * 100} value={Math.round(zoom * 100)}
        onChange={(value) => setSliding(clampZoom(value / 100))}
        onAfterChange={(value) => { setSliding(null); screen.save({ ...place, zoom: clampZoom(value / 100) }) }} aria-label="画面大小" />
    </div>
    <div className="screenPlaceActions">
      <Button color="primary" onClick={onAdjust}>拖动调整位置和大小</Button>
      <Button fill="outline" disabled={isDefaultPlace(place)} onClick={() => screen.save(DEFAULT_SCREEN_PLACE)}>还原</Button>
    </div>
  </section>
}
