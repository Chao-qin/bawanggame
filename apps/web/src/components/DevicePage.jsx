import { Button } from 'antd-mobile'
import { cloudBackupAvailable, readStoredSyncCode } from '../cloud-backup.js'
import { useEffect, useState } from 'react'
import { describeDevice, deviceSnapshot } from '../device-info.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }

/** L1 设备详情: what this browser can do and where the local data lives. No user-agent string is shown. */
export function DevicePage({ onOpenSaves, onOpenSettings, onOpenProfile, onOpenBackup }) {
  const [rows, setRows] = useState(() => describeDevice(deviceSnapshot()))
  const [counts, setCounts] = useState(null)
  const [error, setError] = useState('')
  const syncCode = readStoredSyncCode()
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
      <ListRow title="同步码" subtitle={syncCode ? '已保存，可在新设备输入取回云备份' : '还没有生成同步码'} meta={syncCode ? '已保存' : '未生成'}
        actions={cloudBackupAvailable() ? <Button size="small" fill="outline" onClick={onOpenBackup}>{syncCode ? '管理' : '生成'}</Button> : null} />
      <ListRow title="云备份" subtitle="最近 3 份，90 天有效；换设备用同步码恢复" meta={syncCode ? '已连接' : '未连接'}
        actions={cloudBackupAvailable() ? <Button size="small" fill="outline" onClick={onOpenBackup}>打开</Button> : null} />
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