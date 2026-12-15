import { Button, Toast } from 'antd-mobile'
import { cloudBackupAvailable, deleteCloudAccount, forgetStoredSyncCode, formatSyncCode, readStoredSyncCode } from '../cloud-backup.js'
import { currentDeviceId, maskSyncCode, readDevices, registerDevice, removeDevice } from '../device-registry.js'
import { useEffect, useState } from 'react'
import { describeDevice, deviceSnapshot } from '../device-info.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import { useConfirm } from './use-confirm.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }

/** L1 设备详情: what this browser can do and where the local data lives. No user-agent string is shown. */
export function DevicePage({ onOpenSaves, onOpenSettings, onOpenProfile, onOpenBackup }) {
  const [rows, setRows] = useState(() => describeDevice(deviceSnapshot()))
  const [counts, setCounts] = useState(null)
  const [error, setError] = useState('')
  const [syncCode, setSyncCode] = useState(() => readStoredSyncCode())
  const [devices, setDevices] = useState([])
  const [currentId, setCurrentId] = useState(() => currentDeviceId())
  const [busy, setBusy] = useState(false)
  const confirm = useConfirm(true)
  const stamp = (at) => at ? new Date(at).toLocaleString('zh-CN', { hour12: false }) : '—'
  const refreshDevices = () => { setDevices(readDevices()); setCurrentId(currentDeviceId()) }
  useEffect(() => { registerDevice(); refreshDevices() }, [])
  useEffect(() => {
    let alive = true
    const base = deviceSnapshot()
    Promise.all([
      base.storageApi?.estimate?.().catch(() => null) || null,
      base.storageApi?.persisted?.().catch(() => null) || null,
      createSaveLibraryCatalog().list().catch((why) => { if (alive) setError(why?.message || '无法读取存档'); return [] }),
    ]).then(([storage, persisted, saves]) => {
      if (!alive) return
      setRows(describeDevice({ ...base, storage, persisted }))
      setCounts((saves || []).reduce((total, row) => ({ ...total, [row.platform]: (total[row.platform] || 0) + 1 }), {}))
    })
    return () => { alive = false }
  }, [])
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">设备与同步</Text>
      <Text as="h2" size="title">这台设备</Text>
      <Text size="meta" tone="muted">这些信息只在本机读取，不会上传。</Text>
    </SurfaceCard>

    <SurfaceCard padding="none">
      {rows.map((row) => <ListRow key={row.id} title={row.label} subtitle={row.detail} meta={row.value} />)}
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="同步码" subtitle={syncCode ? `已保存 ${maskSyncCode(formatSyncCode(syncCode))}` : '还没有生成同步码；生成后才能上传和取回云备份'} meta={syncCode ? undefined : '未生成'}
        actions={cloudBackupAvailable() ? <Button size="small" fill="outline" onClick={onOpenBackup}>{syncCode ? '管理' : '生成'}</Button> : null}>
        {syncCode && cloudBackupAvailable() && <div className="settingsChips">
          <Button size="mini" fill="outline" onClick={async () => {
            try { await navigator.clipboard.writeText(formatSyncCode(syncCode)); Toast.show({ content: '同步码已复制' }) } catch { Toast.show({ content: '无法复制同步码' }) }
          }}>复制</Button>
          <Button size="mini" color="danger" fill="outline" disabled={busy} onClick={async () => {
            if (!await confirm('撤销后服务器上的云备份将不再可用，换设备也无法用旧码恢复。本机存档不受影响。', '撤销同步码')) return
            setBusy(true)
            let offline = false
            try { await deleteCloudAccount(syncCode) } catch { offline = true }
            forgetStoredSyncCode()
            setSyncCode('')
            setBusy(false)
            Toast.show({ content: offline ? '服务器未响应，已在本地撤销；旧码不再显示' : '同步码已撤销' })
          }}>撤销</Button>
        </div>}
      </ListRow>
      <ListRow title="云备份" subtitle="最近 3 份，90 天有效；换设备用同步码恢复" meta={syncCode ? '已连接' : '未连接'}
        actions={cloudBackupAvailable() ? <Button size="small" fill="outline" onClick={onOpenBackup}>打开</Button> : null} />
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="设备记录" subtitle="只在本机记录哪些浏览器用过这个应用；不是登录，也不会上传" meta={devices.length ? `${devices.length} 条` : '无'} />
      {devices.map((device) => <ListRow key={device.id} title={device.name || '浏览器'} meta={device.id === currentId ? '本机' : ''}
        subtitle={`首次 ${stamp(device.firstSeenAt)} · 最近 ${stamp(device.lastSeenAt)}`}
        actions={<Button size="mini" fill="none" onClick={async () => {
          if (!await confirm('只移除这条本机记录，不会删除游戏、存档或云备份。', '移除记录')) return
          removeDevice(device.id)
          refreshDevices()
        }}>移除</Button>} />)}
      {!devices.length && <ListRow title="没有设备记录" subtitle="重新登记只写一条本机记录，不会上传" actions={<Button size="small" fill="outline" onClick={() => { registerDevice(); refreshDevices() }}>重新登记</Button>} />}
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="本机存档" meta={counts === null ? '读取中…' : `${Object.values(counts).reduce((a, b) => a + b, 0)} 槽`}
        subtitle={counts === null ? '读取中…' : Object.entries(counts).map(([platform, count]) => `${PLATFORM_LABEL[platform] || platform} ${count}`).join(' · ') || '还没有存档'}
        actions={<Button size="small" fill="outline" onClick={onOpenSaves}>打开</Button>} />
      <ListRow title="设置" subtitle="主题、材质、默认键盘" actions={<Button size="small" fill="outline" onClick={onOpenSettings}>打开</Button>} />
      <ListRow title="我的" subtitle="本机玩家与存档概览" actions={<Button size="small" fill="outline" onClick={onOpenProfile}>打开</Button>} />
    </SurfaceCard>

    {error && <StateView state="error" title="读取失败" description={error} />}
  </div>
}