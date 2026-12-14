import { Button } from 'antd-mobile'
import { BrandMark } from '../brand/Brand.jsx'
import { percentOf } from '../DownloadTray.jsx'
import { useDownloads } from '../use-downloads.js'

/**
 * The short page between a shared link and its game: checking the device, downloading, installing. It is also the
 * honest failure page when a link has no source that can restore the game.
 */
export function DirectPlayGate({ direct, onRetry, onBack }) {
  const [jobs] = useDownloads()
  if (!direct) return null
  const job = direct.jobId ? jobs.find((item) => item.id === direct.jobId) : null
  const percent = job ? percentOf(job) : null
  const working = direct.status !== 'error'
  return <div className="directGate" role={working ? 'status' : 'alert'} aria-live="polite">
    <section className="directGateCard">
      <div className="directGateMark" aria-hidden="true"><BrandMark /></div>
      <p className="directGateKicker">链接一键直达</p>
      <h2>{direct.game?.name || direct.game?.file || '正在准备游戏'}</h2>
      {working ? <>
        <p className="directGatePhase">{direct.label || '正在检查本机游戏…'}</p>
        <div className={percent == null ? 'directGateBar directGateBarWaiting' : 'directGateBar'} aria-hidden="true">
          <i style={percent == null ? undefined : { width: `${percent}%` }} />
        </div>
        <p className="directGateNote">{percent == null ? '下载完成后会自动进入游戏' : `正在下载 ${percent}%，完成后自动进入游戏`}</p>
      </> : <>
        <p className="directGateError">{direct.message}</p>
        <div className="directGateActions">
          <Button color="primary" onClick={onRetry}>重试</Button>
          <Button fill="outline" onClick={onBack}>返回大厅</Button>
        </div>
      </>}
    </section>
  </div>
}
