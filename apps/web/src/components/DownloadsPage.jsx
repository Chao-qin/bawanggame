import { Button } from 'antd-mobile'
import { useState } from 'react'
import { formatBytes, percentOf } from '../DownloadTray.jsx'
import { DOWNLOAD_STATUS } from '../downloads.js'
import { canInstall, installDownloaded } from '../download-install.js'
import { readable } from '../readable.js'
import { useDownloads } from '../use-downloads.js'
import { BrandMark } from '../brand/Brand.jsx'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const ACTIVE = new Set([DOWNLOAD_STATUS.queued, DOWNLOAD_STATUS.downloading])
const RESUMABLE = new Set([DOWNLOAD_STATUS.paused, DOWNLOAD_STATUS.interrupted, DOWNLOAD_STATUS.failed])
const READY = new Set([DOWNLOAD_STATUS.ready, DOWNLOAD_STATUS.done])
const LABEL = {
  [DOWNLOAD_STATUS.queued]: '等待中', [DOWNLOAD_STATUS.downloading]: '下载中', [DOWNLOAD_STATUS.paused]: '已暂停',
  [DOWNLOAD_STATUS.interrupted]: '已中断', [DOWNLOAD_STATUS.failed]: '下载失败', [DOWNLOAD_STATUS.ready]: '待入库', [DOWNLOAD_STATUS.done]: '待入库',
}

/** L1 下载中心 page: every queued/paused/finished task, with the same actions as the floating ball. */
export function DownloadsPage() {
  const [jobs, queue] = useDownloads()
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const visible = jobs.filter((job) => job.status !== DOWNLOAD_STATUS.cancelled)
  const act = async (id, action) => {
    setBusy(id)
    setNotice('')
    try {
      const job = jobs.find((item) => item.id === id)
      if (action === 'pause') queue.pause(id)
      else if (action === 'resume') await queue.resume(id)
      else if (action === 'install' && job) await installDownloaded(job, queue)
      else if (action === 'remove') await queue.cancel(id)
    } catch (error) {
      setNotice(readable(error, '下载操作失败'))
    } finally {
      setBusy('')
    }
  }
  if (!visible.length) return <StateView state="empty" icon={<BrandMark />} title="没有下载任务" description="从商城或游戏库开始下载后，任务会出现在这里。" />
  return <div className="settingsPage">
    {notice && <Text className="saveCenterError" tone="danger" role="alert">{notice}</Text>}
    <SurfaceCard padding="none">
      {visible.map((job) => {
        const percent = percentOf(job)
        const ready = READY.has(job.status)
        return <article className="downloadPageRow" key={job.id}>
          <div className="downloadPageHead">
            <Text as="strong" size="body" weight={700}>{job.label || '下载任务'}</Text>
            <Text size="meta" tone={job.status === DOWNLOAD_STATUS.failed ? 'danger' : 'muted'}>{LABEL[job.status] || job.status}</Text>
          </div>
          <div className="downloadPageTrack" role="progressbar" aria-label={job.label || '下载进度'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
            <span style={percent === null ? undefined : { width: `${percent}%` }} />
          </div>
          <div className="downloadPageFoot">
            <Text size="meta" tone="muted">{formatBytes(job.loaded)}{job.total ? ` / ${formatBytes(job.total)}` : ''}</Text>
            <span className="downloadPageActions">
              {ACTIVE.has(job.status) && <Button size="mini" fill="outline" disabled={Boolean(busy)} onClick={() => act(job.id, 'pause')}>暂停</Button>}
              {RESUMABLE.has(job.status) && <Button size="mini" color="primary" disabled={Boolean(busy)} onClick={() => act(job.id, 'resume')}>{job.status === DOWNLOAD_STATUS.failed ? '重试' : '继续'}</Button>}
              {ready && canInstall(job) && <Button size="mini" color="primary" disabled={Boolean(busy)} onClick={() => act(job.id, 'install')}>入库</Button>}
              <Button size="mini" fill="outline" color="danger" disabled={Boolean(busy)} onClick={() => act(job.id, 'remove')}>删除</Button>
            </span>
          </div>
        </article>
      })}
    </SurfaceCard>
  </div>
}