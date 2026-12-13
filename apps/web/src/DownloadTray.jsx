import { useEffect, useRef, useState } from 'react'
import { DOWNLOAD_STATUS } from './downloads.js'
import { useDownloads } from './use-downloads.js'

const ACTIVE = new Set([DOWNLOAD_STATUS.queued, DOWNLOAD_STATUS.downloading])
const RESUMABLE = new Set([DOWNLOAD_STATUS.paused, DOWNLOAD_STATUS.interrupted, DOWNLOAD_STATUS.failed])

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
  if (!job.total) return null
  return Math.max(0, Math.min(100, Math.round((job.loaded / job.total) * 100)))
}

const STATUS_TEXT = {
  [DOWNLOAD_STATUS.queued]: '等待中',
  [DOWNLOAD_STATUS.downloading]: '下载中',
  [DOWNLOAD_STATUS.paused]: '已暂停',
  [DOWNLOAD_STATUS.interrupted]: '已中断',
  [DOWNLOAD_STATUS.failed]: '下载失败',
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

function JobRow({ job, speed, onAction }) {
  const percent = percentOf(job)
  // 继续 is only safe while the page that asked for the file is still waiting for it. After a reload the
  // original caller is gone; reopening the store/game reattaches to the stored bytes.
  const resumable = job.status === DOWNLOAD_STATUS.paused && job.live
  const active = ACTIVE.has(job.status)
  return <div className="downloadRow">
    <div className="downloadRowTop">
      <strong title={job.label || job.url}>{job.label || '下载任务'}</strong>
      <span className="downloadRowStatus">{STATUS_TEXT[job.status] || job.status}</span>
    </div>
    <div className="downloadTrack" role="progressbar" aria-label={job.label || '下载进度'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
      <span className={'downloadFill' + (percent === null ? ' downloadFillUnknown' : '')} style={percent === null ? undefined : { width: `${percent}%` }} />
    </div>
    <div className="downloadRowBottom">
      <span>
        {percent !== null ? `${percent}% · ` : ''}
        {formatBytes(job.loaded)}{job.total ? ' / ' + formatBytes(job.total) : ''}
        {job.status === DOWNLOAD_STATUS.downloading && speed ? ' · ' + formatSpeed(speed) : ''}
      </span>
      <span className="downloadRowActions">
        {active && <button type="button" className="downloadControl" onClick={() => onAction('pause', job)}>暂停</button>}
        {resumable && <button type="button" className="downloadControl downloadControlPrimary" onClick={() => onAction('resume', job)}>继续</button>}
        <button type="button" className="downloadControl" onClick={() => onAction('cancel', job)}>取消</button>
      </span>
    </div>
    {job.error && <span className="downloadError" role="status">{job.error}</span>}
  </div>
}

/**
 * The always-available download surface: a compact bar while something runs, a notice when a previous page kept
 * partial bytes, and a list behind it. Fixed to the layout's bottom, inside #root, so it follows a turned page.
 */
export function DownloadTray() {
  const [jobs, queue] = useDownloads()
  const [open, setOpen] = useState(false)
  const speeds = useSpeed(jobs)
  const visible = jobs.filter((job) => job.status !== DOWNLOAD_STATUS.done)
  const active = visible.filter((job) => ACTIVE.has(job.status))
  const resumable = visible.filter((job) => RESUMABLE.has(job.status))
  if (!visible.length) return null

  const onAction = (action, job) => {
    if (action === 'pause') queue.pause(job.id)
    if (action === 'resume') queue.resume(job.id).catch(() => {})
    if (action === 'cancel') queue.cancel(job.id).catch(() => {})
  }
  const current = active.find((job) => job.status === DOWNLOAD_STATUS.downloading) || active[0] || resumable[0]
  const currentPercent = percentOf(current)
  const livePause = current?.status === DOWNLOAD_STATUS.paused && current.live
  const retryHint = current?.id?.startsWith('store:swf:')
    ? '回到「直链添加」重新填写同一地址'
    : current?.id?.startsWith('store:')
      ? '回到商城重新点击该游戏'
      : '重新打开游戏'
  const others = visible.length > 1 ? `（共 ${visible.length} 个任务）` : ''
  const notice = current && RESUMABLE.has(current.status)
    ? current.status === DOWNLOAD_STATUS.failed
      ? `下载失败：${current.label || '任务'}${others}。${retryHint}即可重试`
      : livePause
        ? `下载已暂停：${current.label || '任务'}${currentPercent !== null ? `（${currentPercent}%）` : ''}${others}`
        : `上次下载已中断：${current.label || '任务'}${currentPercent !== null ? `（${currentPercent}%）` : ''}${others}。${retryHint}即可续传`
    : ''

  return <div className="downloadDock" data-open={open || undefined}>
    {notice && <div className="downloadNotice" role="status" aria-live="polite">
      <span>{notice}</span>
      <span className="downloadNoticeActions">
        {livePause && <button type="button" className="downloadControl downloadControlPrimary" onClick={() => onAction('resume', current)}>继续</button>}
        <button type="button" className="downloadControl" onClick={() => setOpen((value) => !value)}>{open ? '收起' : '详情'}</button>
        <button type="button" className="downloadControl" onClick={() => onAction('cancel', current)}>取消</button>
      </span>
    </div>}
    {active.length > 0 && !notice && current && <div className="downloadBar">
      <button type="button" className="downloadBarMain" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="展开下载中心">
        <span className="downloadBarText">
          <strong>{current.label || '下载任务'}</strong>
          <span>{STATUS_TEXT[current.status]}{currentPercent !== null ? ` · ${currentPercent}%` : ''}
            {current.status === DOWNLOAD_STATUS.downloading && speeds.get(current.id) ? ` · ${formatSpeed(speeds.get(current.id))}` : ''}
            {current.error ? ` · ${current.error}` : ''}
            {active.length > 1 ? ` · 共 ${visible.length} 个任务` : ''}</span>
        </span>
        <span className="downloadTrack downloadTrackCompact" aria-hidden="true">
          <span className="downloadFill" style={currentPercent === null ? undefined : { width: `${currentPercent}%` }} />
        </span>
      </button>
      <span className="downloadBarActions">
        {ACTIVE.has(current.status) && <button type="button" className="downloadControl" onClick={() => onAction('pause', current)}>暂停</button>}
        <button type="button" className="downloadControl" onClick={() => onAction('cancel', current)}>取消</button>
        <button type="button" className="downloadControl" onClick={() => setOpen((value) => !value)}>{open ? '收起' : '详情'}</button>
      </span>
    </div>}
    {open && <div className="downloadPanel" role="region" aria-label="下载中心">
      <div className="downloadPanelHead">
        <strong>下载中心</strong>
        <button type="button" className="downloadControl" onClick={() => setOpen(false)}>收起</button>
      </div>
      {!queue.persistent && <p className="downloadPanelNote">当前浏览器无法保存下载进度，刷新后需要重新下载。</p>}
      {visible.some((job) => RESUMABLE.has(job.status) && !job.live) && <p className="downloadPanelNote">中断的任务会保留已下载部分；回到商城或游戏重新开始即可续传。</p>}
      {visible.map((job) => <JobRow key={job.id} job={job} speed={speeds.get(job.id)} onAction={onAction} />)}
    </div>}
  </div>
}
