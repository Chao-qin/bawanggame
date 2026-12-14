import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DownloadBallAlertIcon, DownloadBallDoneIcon, DownloadBallIcon } from './components/DownloadBallIcons.jsx'
import { DOWNLOAD_STATUS } from './downloads.js'
import { canInstall, installDownloaded, resumeDownloaded } from './download-install.js'
import { readable } from './readable.js'
import { useDownloads } from './use-downloads.js'

const ACTIVE = new Set([DOWNLOAD_STATUS.queued, DOWNLOAD_STATUS.downloading])
const ATTENTION = new Set([DOWNLOAD_STATUS.paused, DOWNLOAD_STATUS.interrupted, DOWNLOAD_STATUS.failed])
const READY = new Set([DOWNLOAD_STATUS.ready, DOWNLOAD_STATUS.done])
const BALL_STORAGE = 'xiaochao.download-ball'
const DOCK_AFTER_MS = 2000
const BALL_ROOM = 30

export function formatBytes(value) {
  const n = Math.max(0, Number(value) || 0)
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB'
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' KB'
  return Math.round(n) + ' B'
}

export function formatSpeed(bytesPerSecond) {
  const speed = Math.max(0, Number(bytesPerSecond) || 0)
  return speed > 0 ? formatBytes(speed) + '/s' : ''
}

export function percentOf(job) {
  if (!job) return null
  if (READY.has(job.status)) return 100
  if (!job.total) return null
  return Math.max(0, Math.min(100, Math.round((job.loaded / job.total) * 100)))
}

function overallPercent(jobs) {
  const live = jobs.filter((job) => ACTIVE.has(job.status) || ATTENTION.has(job.status))
  const pool = live.length ? live : jobs
  if (!pool.length) return null
  if (pool.every((job) => READY.has(job.status))) return 100
  const known = pool.filter((job) => job.total)
  if (!known.length) return pool.some((job) => job.status === DOWNLOAD_STATUS.downloading) ? null : 0
  const loaded = known.reduce((total, job) => total + (Number(job.loaded) || 0), 0)
  const total = known.reduce((sum, job) => sum + job.total, 0)
  return total ? Math.max(0, Math.min(100, Math.round((loaded / total) * 100))) : null
}

const STATUS_TEXT = {
  [DOWNLOAD_STATUS.queued]: '等待中',
  [DOWNLOAD_STATUS.downloading]: '下载中',
  [DOWNLOAD_STATUS.paused]: '已暂停',
  [DOWNLOAD_STATUS.interrupted]: '已中断',
  [DOWNLOAD_STATUS.failed]: '下载失败',
  [DOWNLOAD_STATUS.ready]: '待入库',
  [DOWNLOAD_STATUS.done]: '待入库',
}

function stateOf(job) {
  if (job.status === DOWNLOAD_STATUS.ready || job.status === DOWNLOAD_STATUS.done) {
    return canInstall(job) ? { label: '待入库', tone: 'ready' } : { label: '已缓存', tone: 'muted' }
  }
  const tone = job.status === DOWNLOAD_STATUS.failed ? 'danger'
    : job.status === DOWNLOAD_STATUS.interrupted || job.status === DOWNLOAD_STATUS.paused ? 'warn'
      : job.status === DOWNLOAD_STATUS.downloading ? 'accent' : 'muted'
  return { label: STATUS_TEXT[job.status] || job.status, tone }
}

/** Samples downloads on a timer: the manager emits bytes, the tray turns them into a human speed. */
function useSpeed(jobs) {
  const samples = useRef(new Map())
  const [, setTick] = useState(0)
  const active = jobs.some((job) => job.status === DOWNLOAD_STATUS.downloading)
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setTick((value) => value + 1), 800)
    return () => clearInterval(timer)
  }, [active])

  const speeds = new Map()
  const at = typeof performance !== 'undefined' ? performance.now() : Date.now()
  for (const job of jobs) {
    if (job.status !== DOWNLOAD_STATUS.downloading) {
      samples.current.delete(job.id)
      continue
    }
    const previous = samples.current.get(job.id)
    if (!previous) {
      samples.current.set(job.id, { at, loaded: job.loaded, speed: 0 })
      speeds.set(job.id, 0)
      continue
    }
    const seconds = (at - previous.at) / 1000
    if (seconds < 0.45) {
      speeds.set(job.id, previous.speed)
      continue
    }
    const speed = Math.max(0, (job.loaded - previous.loaded) / seconds)
    samples.current.set(job.id, { at, loaded: job.loaded, speed })
    speeds.set(job.id, speed)
  }
  return speeds
}

function readBallPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(BALL_STORAGE) || '{}')
    const side = saved.side === 'left' ? 'left' : 'right'
    const ratio = Number(saved.ratio)
    return { side, ratio: Number.isFinite(ratio) ? Math.min(0.92, Math.max(0.08, ratio)) : 0.42 }
  } catch (_) {
    return { side: 'right', ratio: 0.42 }
  }
}

function writeBallPosition(position) {
  try { localStorage.setItem(BALL_STORAGE, JSON.stringify(position)) } catch (_) {}
}

function cssNumber(name, fallback) {
  if (typeof window === 'undefined') return fallback
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(value) && value > 0 ? value : fallback
}

// The ball's centre while a finger drags it: inside the page's safe room, with the same 8–92% band the saved position
// uses. The emulator-screen avoidance is applied when the drag settles, so the ball can pass over the picture.
function clampBallTop(clientY, viewport) {
  const height = viewport.height || 844
  const min = (viewport.safeTop || 0) + BALL_ROOM
  const max = height - (viewport.safeBottom || 0) - BALL_ROOM
  const y = Math.min(0.92, Math.max(0.08, clientY / height)) * height
  return max <= min ? Math.max(8, height / 2) : Math.min(max, Math.max(min, y))
}

/** Where the ball's centre settles for a saved position: inside the safe room and out of the emulator picture. */
function ballTopFor(position, viewport, screen, docked) {
  const height = viewport.height || 844
  const min = (viewport.safeTop || 0) + BALL_ROOM
  const max = height - (viewport.safeBottom || 0) - BALL_ROOM
  if (max <= min) return Math.max(8, height / 2)
  let y = Math.min(max, Math.max(min, position.ratio * height))
  if (screen) {
    // orientation.js already returns getBoundingClientRect() in the turned layout's coordinates for nodes inside
    // #root, so this rect and the ball's top share one coordinate system on both normal and forced-rotation pages.
    const half = docked ? 22 : 28
    const ballX = position.side === 'right' ? viewport.width - half : half
    const overlapsX = ballX + half > screen.left && ballX - half < screen.right
    if (overlapsX && y + half > screen.top && y - half < screen.bottom) {
      const above = screen.top - half - 12
      const below = screen.bottom + half + 12
      if (above >= min) y = above
      else if (below <= max) y = below
    }
  }
  return Math.min(max, Math.max(min, y))
}

// The layout viewport, not the physical one: a page the app turned by 90° is as high as --viewport-height on screen.
function viewportSize() {
  if (typeof window === 'undefined') return { width: 390, height: 844, safeTop: 0, safeBottom: 0 }
  return {
    width: cssNumber('--viewport-width', window.innerWidth || 390),
    height: cssNumber('--viewport-height', window.innerHeight || 844),
    safeTop: cssNumber('--safe-area-top', 0),
    safeBottom: cssNumber('--safe-area-bottom', 0),
  }
}

/** The rectangle the emulator draws in. The ball stays in the letterbox instead of on top of the game. */
function useGameScreenRect() {
  const [rect, setRect] = useState(null)
  useEffect(() => {
    let frame = 0
    let observer
    const measure = () => {
      frame = 0
      const nodes = [...document.querySelectorAll('#display, .playerStage canvas, .runtime-view canvas, .flashRuffleHost')]
      let next = null
      for (const node of nodes) {
        const box = node.getBoundingClientRect()
        if (box.width < 40 || box.height < 40) continue
        if (box.bottom < 0 || box.top > (window.innerHeight || 0)) continue
        if (!next || box.width * box.height > next.width * next.height) next = { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width, height: box.height }
      }
      setRect((current) => current && next
        && current.top === next.top && current.bottom === next.bottom && current.left === next.left && current.right === next.right
        ? current : next)
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(measure)
    }
    schedule()
    const timer = setInterval(measure, 1500)
    window.addEventListener('resize', schedule)
    window.addEventListener('orientationchange', schedule)
    window.addEventListener('xiaochao:viewportchange', schedule)
    window.visualViewport?.addEventListener('resize', schedule)
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(schedule)
      document.querySelectorAll('#display, canvas, .flashRuffleHost').forEach((node) => observer.observe(node))
    }
    return () => {
      clearInterval(timer)
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('orientationchange', schedule)
      window.removeEventListener('xiaochao:viewportchange', schedule)
      window.visualViewport?.removeEventListener('resize', schedule)
      observer?.disconnect()
    }
  }, [])
  return rect
}

function useViewport() {
  const [size, setSize] = useState(viewportSize)
  useEffect(() => {
    const update = () => setSize(viewportSize())
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    window.addEventListener('xiaochao:viewportchange', update)
    window.visualViewport?.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      window.removeEventListener('xiaochao:viewportchange', update)
      window.visualViewport?.removeEventListener('resize', update)
    }
  }, [])
  return size
}

function metaLine(job, speed) {
  const percent = percentOf(job)
  if (job.status === DOWNLOAD_STATUS.downloading) {
    return [percent !== null ? `${percent}%` : null, `${formatBytes(job.loaded)}${job.total ? ' / ' + formatBytes(job.total) : ''}`, speed ? formatSpeed(speed) : null]
      .filter(Boolean).join(' · ')
  }
  if (job.status === DOWNLOAD_STATUS.queued) return `${formatBytes(job.loaded)} · 等待前面的任务`
  if (job.status === DOWNLOAD_STATUS.paused) return `${percent !== null ? `${percent}% · ` : ''}已保存 ${formatBytes(job.loaded)}`
  if (job.status === DOWNLOAD_STATUS.interrupted) return `${percent !== null ? `${percent}% · ` : ''}已保存 ${formatBytes(job.loaded)}，可继续`
  if (job.status === DOWNLOAD_STATUS.failed) return `${formatBytes(job.loaded)}${job.total ? ' / ' + formatBytes(job.total) : ''} · 可重试`
  if (READY.has(job.status)) return `${formatBytes(job.loaded)} · ${canInstall(job) ? '尚未写入本机库' : '已缓存，打开对应游戏后生效'}`
  return formatBytes(job.loaded)
}

function JobRow({ job, speed, busy, onAction }) {
  const percent = percentOf(job)
  const state = stateOf(job)
  const resumable = job.status === DOWNLOAD_STATUS.interrupted || job.status === DOWNLOAD_STATUS.paused || job.status === DOWNLOAD_STATUS.failed
  const active = ACTIVE.has(job.status)
  const ready = READY.has(job.status)
  return <article className="downloadItem" data-status={job.status} data-tone={state.tone}>
    <div className="downloadItemHead">
      <span className="downloadState" data-tone={state.tone}>{state.label}</span>
      <strong className="downloadItemName" title={job.label || job.url}>{job.label || '下载任务'}</strong>
    </div>
    <div className="downloadItemTrack" role="progressbar" aria-label={job.label || '下载进度'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
      <span className={'downloadItemFill' + (percent === null && !ready ? ' downloadItemFillUnknown' : '')}
        style={percent === null ? undefined : { width: `${percent}%` }} />
    </div>
    <div className="downloadItemFoot">
      <span className="downloadItemMeta">{metaLine(job, speed)}</span>
      <span className="downloadItemActions">
        {active && <button type="button" className="downloadAction" disabled={busy} onClick={() => onAction('pause', job)}>暂停</button>}
        {resumable && <button type="button" className="downloadAction downloadActionPrimary" disabled={busy} onClick={() => onAction('resume', job)}>
          {job.status === DOWNLOAD_STATUS.failed ? '重试' : '继续'}
        </button>}
        {ready && canInstall(job) && <button type="button" className="downloadAction downloadActionPrimary" disabled={busy} onClick={() => onAction('install', job)}>
          {busy ? '入库中…' : '入库'}
        </button>}
        <button type="button" className="downloadAction downloadActionQuiet" disabled={busy} onClick={() => onAction('cancel', job)}>
          {active || job.status === DOWNLOAD_STATUS.paused ? '取消' : '删除'}
        </button>
      </span>
    </div>
    {job.error && <p className="downloadItemError" role="status">{job.error}</p>}
  </article>
}

/**
 * One floating ball for every download the page starts. It docks to an edge after two seconds without a tap (only
 * half of it stays visible) and expands into the download center. While a game runs it sits in the letterbox above or
 * below the emulator screen instead of over the picture.
 */
export function DownloadTray() {
  const [jobs, queue] = useDownloads()
  const [open, setOpen] = useState(false)
  const [docked, setDocked] = useState(true)
  const [peek, setPeek] = useState(false)
  const [position, setPosition] = useState(readBallPosition)
  const [nudge, setNudge] = useState(0)
  const [busyId, setBusyId] = useState('')
  const [notice, setNotice] = useState(null)
  const viewport = useViewport()
  const screen = useGameScreenRect()
  const speeds = useSpeed(jobs)
  const panelRef = useRef(null)
  const ballRef = useRef(null)
  const dockRef = useRef(null)
  const closeRef = useRef(null)
  const wasOpen = useRef(false)
  const drag = useRef(null)
  const suppressClick = useRef(false)
  const previousIds = useRef(new Set())
  const noticeTimer = useRef(0)

  const visible = useMemo(() => jobs.filter((job) => job.status !== DOWNLOAD_STATUS.done || job.loaded > 0), [jobs])
  const active = visible.filter((job) => ACTIVE.has(job.status))
  const attention = visible.filter((job) => ATTENTION.has(job.status))
  const ready = visible.filter((job) => READY.has(job.status))
  const installable = ready.filter((job) => canInstall(job))
  const current = active.find((job) => job.status === DOWNLOAD_STATUS.downloading) || active[0] || attention[0] || ready[0]
  const percent = overallPercent(visible)
  const jobIds = JSON.stringify(visible.map((job) => job.id))
  // One colour and one mark for the whole ball: a task that stopped outranks new bytes, which outrank "ready".
  const ballTone = attention.length
    ? (attention.some((job) => job.status === DOWNLOAD_STATUS.failed) ? 'danger' : 'warn')
    : active.length ? 'accent' : 'ready'
  const BallIcon = ballTone === 'danger' || ballTone === 'warn' ? DownloadBallAlertIcon
    : ballTone === 'ready' ? DownloadBallDoneIcon : DownloadBallIcon
  // A percentage only reads when the ball is whole; the docked half shows waves instead, and its ring carries the
  // percentage across the visible semicircle.
  const showPercent = !docked && ballTone === 'accent' && percent !== null
  // No total yet: the ring reports "still working" in both the whole and the docked half.
  const indeterminate = percent === null && active.some((job) => job.status === DOWNLOAD_STATUS.downloading)

  const bump = () => setNudge((value) => value + 1)
  const flash = (text, failed = false) => {
    setNotice({ text, failed })
    clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(null), 5000)
  }
  useEffect(() => () => clearTimeout(noticeTimer.current), [])

  // A new download shows itself for two seconds, then returns to the edge.
  useEffect(() => {
    const ids = new Set(visible.map((job) => job.id))
    if (!ids.size) {
      previousIds.current = ids
      return undefined
    }
    let added = false
    for (const id of ids) if (!previousIds.current.has(id)) added = true
    previousIds.current = ids
    if (!added) return undefined
    setDocked(false)
    setPeek(true)
    bump()
    const timer = setTimeout(() => setPeek(false), DOCK_AFTER_MS)
    return () => clearTimeout(timer)
  }, [jobIds]) // eslint-disable-line react-hooks/exhaustive-deps

  // Two seconds without a tap: dock to the nearest edge. An open center stays out until it is closed, and a finger on
  // the ball keeps it whole for as long as it is held; the release's bump() starts a fresh timer.
  useEffect(() => {
    if (!visible.length || open || docked) return undefined
    const timer = setTimeout(() => { if (!drag.current) setDocked(true) }, DOCK_AFTER_MS)
    return () => clearTimeout(timer)
  }, [visible.length, open, docked, nudge, position])

  useEffect(() => {
    if (!visible.length) {
      setOpen(false)
      // The ball unmounts with the last job, so a held pointer never delivers its release here: forget the drag or the
      // re-dock guard would keep the next ball whole forever.
      drag.current = null
    }
  }, [visible.length])

  // The ball hides behind the center; keyboard focus follows the user instead of staying on an invisible button,
  // and returns to the ball once the center closes.
  useEffect(() => {
    if (open) {
      wasOpen.current = true
      closeRef.current?.focus({ preventScroll: true })
    } else if (wasOpen.current) {
      wasOpen.current = false
      ballRef.current?.focus({ preventScroll: true })
    }
  }, [open])

  // Escape closes the center; the backdrop below closes it on a tap without passing that tap to the game. While
  // the center is open its few controls keep Tab inside instead of walking the header behind the backdrop.
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        bump()
        return
      }
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const buttons = [...panel.querySelectorAll('button:not([disabled])')]
      if (!buttons.length) return
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      // A row action can remove its own button while focused; bring focus back into the open dialog instead of
      // letting Tab walk the header behind the backdrop.
      if (!panel.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
        return
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const top = useMemo(() => ballTopFor(position, viewport, screen, docked), [position, viewport, screen, docked])
  // While a finger moves the ball, the pointer is the only authority for its top: a render triggered by a side change
  // (or by the jobs list) would otherwise write the memo value, screen avoidance included, over the direct drag write.
  // A layout effect restores the finger's value after every such render, before it can paint.
  useLayoutEffect(() => {
    const state = drag.current
    if (state?.moved && state.top != null) dockRef.current?.style.setProperty('--ball-top', `${state.top}px`)
  })

  function onBallPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return
    // Un-dock before the drag begins: a press should show the whole ball, and it keeps React from re-rendering the
    // position once the finger is already moving it.
    setDocked(false)
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, next: null }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch (_) {}
  }
  function onBallPointerMove(event) {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    if (!state.moved && Math.hypot(event.clientX - state.x, event.clientY - state.y) < 6) return
    if (!state.moved) {
      state.moved = true
      // Stop easing it behind the pointer. The position itself is written straight to the dock and only committed to
      // state on release.
      dockRef.current?.setAttribute('data-dragging', 'true')
    }
    // orientation.js already remaps pointer clientX/clientY into the turned layout for elements inside #root.
    const height = viewport.height || 844
    const next = {
      side: event.clientX < viewport.width / 2 ? 'left' : 'right',
      ratio: Math.min(0.92, Math.max(0.08, event.clientY / height)),
    }
    if (next.side !== state.next?.side) {
      // A side change is a rare, real state change (the dock is anchored to the other edge), so let React update it.
      state.next = next
      setPosition(next)
    }
    state.next = next
    // One style write per pointer event: the dock's transform is off the layout path, so the ball stays under the
    // finger instead of easing behind it (or waiting for the next animation frame). `state.top` lets the layout
    // effect above put the same value back after any render during the drag.
    state.top = clampBallTop(event.clientY, viewport)
    dockRef.current?.style.setProperty('--ball-top', `${state.top}px`)
  }
  function onBallPointerUp(event) {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    drag.current = null
    dockRef.current?.removeAttribute('data-dragging')
    if (state.moved) {
      const next = state.next || position
      suppressClick.current = true
      setPosition(next)
      writeBallPosition(next)
      // The drag wrote `--ball-top` directly; React may not rewrite it if the memo value happens to be unchanged, so
      // settle it here explicitly (this is what applies the emulator-screen avoidance after a release over the game).
      dockRef.current?.style.setProperty('--ball-top', `${ballTopFor(next, viewport, screen, false)}px`)
      setTimeout(() => { suppressClick.current = false }, 350)
    }
    bump()
  }
  function onBallClick() {
    if (suppressClick.current) return
    setOpen((value) => !value)
    setDocked(false)
    bump()
  }

  async function onAction(action, job) {
    if (action === 'pause') {
      queue.pause(job.id)
      return
    }
    if (action === 'cancel') {
      queue.cancel(job.id).catch(() => {})
      return
    }
    setBusyId(job.id)
    try {
      if (action === 'install') {
        const result = await installDownloaded(job, queue)
        flash(result.duplicate ? `「${result.name}」已在本机库中` : `「${result.name}」已加入本机库`)
      } else if (action === 'resume') {
        if (job.live) {
          // The page that asked for this file still waits for it; it installs/uses the result itself.
          await queue.resume(job.id)
        } else if (canInstall(job)) {
          const result = await resumeDownloaded(job, queue)
          flash(result.duplicate ? `「${result.name}」已在本机库中` : `「${result.name}」已继续下载并加入本机库`)
        } else {
          await queue.resume(job.id)
          flash('已继续下载；重新打开对应游戏后生效')
        }
      }
    } catch (error) {
      flash(readable(error, '操作失败，请重试'), true)
    } finally {
      setBusyId('')
    }
  }

  if (!visible.length) return null

  const groups = [
    { id: 'active', title: '进行中', jobs: active },
    { id: 'attention', title: '待处理', jobs: attention },
    { id: 'ready', title: '已下载', jobs: ready },
  ].filter((group) => group.jobs.length)

  const summary = percent === null ? `${visible.length} 个任务` : `${visible.length} 个任务 · ${percent}%`
  return <>
    <div ref={dockRef} className={`downloadBallDock ${position.side}${docked ? ' docked' : ''}${open ? ' open' : ''}${peek ? ' peek' : ''}`}
      style={{ '--ball-top': `${top}px` }} data-count={visible.length}>
      <button ref={ballRef} type="button" className={'downloadBall' + (indeterminate ? ' downloadBallSpinning' : '')}
        data-tone={ballTone} aria-label={`下载中心，${summary}`} aria-expanded={open} onClick={onBallClick}
        onPointerDown={onBallPointerDown} onPointerMove={onBallPointerMove} onPointerUp={onBallPointerUp} onPointerCancel={onBallPointerUp}
        onLostPointerCapture={onBallPointerUp}>
        <span className={'downloadBallRing' + (indeterminate ? ' downloadBallRingSpinning' : '')}
          style={percent === null ? undefined : { '--ball-progress': `${percent * 3.6}deg`, '--ball-progress-half': `${percent * 1.8}deg` }}
          aria-hidden="true" />
        <span className="downloadBallCore" aria-hidden="true">
          {docked
            // Only half the ball is on screen: a mark whose centre sits off screen reads as a cropped, ugly icon.
            // Overlapping liquid waves carry the tone and the "working" motion instead.
            ? <span className="downloadBallWaves">
              {[0, 1, 2].map((index) => <i key={index}>
                <svg viewBox="0 0 96 24" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M0 13 Q3 5 6 13 T12 13 T18 13 T24 13 T30 13 T36 13 T42 13 T48 13 T54 13 T60 13 T66 13 T72 13 T78 13 T84 13 T90 13 T96 13 V24 H0 Z" />
                </svg>
              </i>)}
            </span>
            : showPercent
              ? <span className="downloadBallReadout">
                <span className="downloadBallReadoutIcon"><DownloadBallIcon /></span>
                <span className="downloadBallPercent">{percent}<span className="downloadBallPercentSign">%</span></span>
              </span>
              : <span className="downloadBallIcon"><BallIcon /></span>}
        </span>
        {visible.length > 1 && <span className="downloadBallCount" aria-hidden="true">{visible.length}</span>}
        {(attention.length > 0 || installable.length > 0) && <span className="downloadBallAlert" aria-hidden="true" />}
      </button>
      {peek && current && <span className="downloadBallPeek" data-tone={ballTone} role="status">
        <strong>{current.label || '下载任务'}</strong>
        <span>{stateOf(current).label}{percent !== null ? ` · ${percent}%` : ''}</span>
      </span>}
    </div>
    {open && <div className="downloadCenterBackdrop" aria-hidden="true"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => { setOpen(false); bump() }} />}
    {open && <section ref={panelRef} className="downloadCenter" role="dialog" aria-modal="true" aria-label="下载中心">
      <span className="downloadCenterGrip" aria-hidden="true" />
      <header className="downloadCenterHead">
        <div className="downloadCenterTitle">
          <strong>下载中心</strong>
          <span>{summary}</span>
        </div>
        <div className="downloadCenterHeadActions">
          {active.some((job) => job.status === DOWNLOAD_STATUS.downloading) && <button type="button" className="downloadAction" onClick={() => active.forEach((job) => queue.pause(job.id))}>全部暂停</button>}
          <button ref={closeRef} type="button" className="downloadAction downloadActionQuiet" onClick={() => { setOpen(false); bump() }}>收起</button>
        </div>
      </header>
      {notice && <p className="downloadCenterNotice" data-failed={notice.failed || undefined} role="status">{notice.text}</p>}
      {!queue.persistent && <p className="downloadCenterNote">当前浏览器无法保存下载进度，刷新后需要重新下载。</p>}
      {installable.length > 0 && <p className="downloadCenterNote">已下载完的游戏还没有写入本机库。点「入库」即可，不必重新下载。</p>}
      {attention.some((job) => !job.live) && <p className="downloadCenterNote">暂停或中断的任务保留了已下载部分，点「继续」会从断点续传。</p>}
      <div className="downloadCenterList">
        {groups.map((group) => <section key={group.id} className="downloadGroup" data-group={group.id}>
          <h2 className="downloadGroupTitle">{group.title}<span>{group.jobs.length}</span></h2>
          {group.jobs.map((job) => <JobRow key={job.id} job={job} speed={speeds.get(job.id)}
            busy={busyId === job.id} onAction={onAction} />)}
        </section>)}
      </div>
    </section>}
  </>
}
