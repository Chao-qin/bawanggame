import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { applySaveImport, planSaveImport } from '../save-catalog.js'
import { createSavePackage, parseSavePackage, savePackageFileName } from '../save-package.js'
import { createdSlots, rollbackImportSnapshot } from '../save-import.js'
import { latestImportSnapshot, removeImportSnapshot, saveImportSnapshot } from '../save-snapshots.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { saveText } from '../local-backup.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const LAST_BACKUP = 'xiaochao.last-backup'
const readBackupStamp = () => { try { return Number(localStorage.getItem(LAST_BACKUP)) || 0 } catch { return 0 } }

/** L1 备份与恢复: one portable package for every runtime, a preview before writing, and the local rollback snapshot.
 *  Account cloud backup is deliberately not faked: this page says what exists and what is still V2.1. */
export function BackupPage({ onOpenSaves }) {
  const catalog = useRef(null)
  if (!catalog.current) catalog.current = createSaveLibraryCatalog()
  const [rows, setRows] = useState(null)
  const [preview, setPreview] = useState(null)
  const [snapshot, setSnapshot] = useState(null)
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [lastBackup, setLastBackup] = useState(readBackupStamp)
  const file = useRef(null)

  const refresh = () => catalog.current.list().then(setRows).catch((why) => { setRows([]); setError(why?.message || '无法读取存档') })
  useEffect(() => { refresh(); latestImportSnapshot().then(setSnapshot).catch(() => {}) }, [])

  const buildPackage = async (slots) => {
    const packed = []
    for (const slot of slots) packed.push(await catalog.current.exportSlot({ platform: slot.platform, gameKey: slot.gameKey, id: slot.id }))
    return createSavePackage({ slots: packed, app: 'xiaochao', at: Date.now() })
  }

  const exportAll = async () => {
    setBusy('export')
    setError('')
    setNotice('')
    try {
      if (!rows?.length) throw new Error('还没有可备份的存档')
      const pkg = await buildPackage(rows)
      await saveText(JSON.stringify(pkg), savePackageFileName(pkg.createdAt))
      const at = Date.now()
      try { localStorage.setItem(LAST_BACKUP, String(at)) } catch {}
      setLastBackup(at)
      setNotice(`已导出 ${rows.length} 个存档槽`)
    } catch (why) {
      setError(why?.message || '导出失败')
    } finally { setBusy('') }
  }

  const readFile = async (event) => {
    const picked = event.target.files?.[0]
    event.target.value = ''
    if (!picked) return
    setBusy('read')
    setError('')
    setReport(null)
    setPreview(null)
    try {
      const pkg = await parseSavePackage(await picked.text())
      const local = await catalog.current.list()
      const plan = planSaveImport(pkg, local)
      setPreview({ pkg, plan })
      setNotice(`读取到 ${pkg.slots.length} 个存档槽，准备导入 ${plan.apply.length} 个`)
    } catch (why) {
      setError(why?.message || '无法读取存档包')
    } finally { setBusy('') }
  }

  const confirmImport = async () => {
    if (!preview) return
    setBusy('import')
    setError('')
    try {
      const result = await applySaveImport(preview.plan, {
        catalog: catalog.current,
        beforeApply: async (plan) => {
          if (!plan.apply.length) return
          const local = plan.apply.map((item) => item.local).filter(Boolean)
          setSnapshot(await saveImportSnapshot(local.length ? await buildPackage(local) : null, { created: createdSlots(plan) }))
        },
      })
      setReport(result)
      setPreview(null)
      setNotice(result.failed.length ? `导入完成：成功 ${result.applied.length}，失败 ${result.failed.length}` : `已导入 ${result.applied.length} 个存档槽`)
      await refresh()
    } catch (why) {
      setError(why?.message || '导入失败')
    } finally { setBusy('') }
  }

  const rollback = async () => {
    if (!snapshot) return
    setBusy('rollback')
    try {
      await rollbackImportSnapshot(snapshot, catalog.current)
      await removeImportSnapshot(snapshot.id)
      setSnapshot(null)
      setNotice('已回滚到导入前快照')
      await refresh()
    } catch (why) {
      setError(why?.message || '回滚失败')
    } finally { setBusy('') }
  }

  const dismiss = async () => {
    await removeImportSnapshot(snapshot?.id)
    setSnapshot(null)
    setNotice('已保留本次导入结果')
  }

  const total = (rows || []).reduce((sum, row) => sum + (Number(row.bytes) || 0), 0)
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">本机备份</Text>
      <Text as="h2" size="title">备份与恢复</Text>
      <Text size="meta" tone="muted">一个文件包含所有运行时的存档槽；导入前会显示将要覆盖的槽位，并保留回滚快照。</Text>
      <Text size="meta" tone="muted">{rows === null ? '正在统计…' : `${rows.length} 个槽位 · ${(total / 1024 / 1024).toFixed(1)} MB${lastBackup ? ` · 上次备份 ${flashSaveStamp(lastBackup)}` : ''}`}</Text>
      <div className="settingsChips">
        <Button color="primary" loading={busy === 'export'} disabled={Boolean(busy) || !rows?.length} onClick={exportAll}>导出备份包</Button>
        <Button fill="outline" loading={busy === 'read'} disabled={Boolean(busy)} onClick={() => file.current?.click()}>导入备份包</Button>
        <Button fill="outline" disabled={Boolean(busy)} onClick={onOpenSaves}>打开存档中心</Button>
      </div>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={readFile} />
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text size="label" tone="accent">云备份</Text>
      <Text as="h2" size="heading">账号云备份</Text>
      <Text size="meta" tone="muted">V2.1 范围：需要账号与服务器，当前版本只提供本机备份包。这里不伪造上传状态。</Text>
      <ListRow title="状态" subtitle="未接入账号与云存储" meta="V2.1" />
    </SurfaceCard>

    {snapshot && <SurfaceCard padding="none">
      <ListRow title="导入前快照" subtitle={flashSaveStamp(snapshot.at)} meta="可回滚"
        actions={<span className="downloadPageActions">
          <Button size="mini" fill="outline" loading={busy === 'rollback'} onClick={rollback}>回滚</Button>
          <Button size="mini" fill="outline" onClick={dismiss}>保留结果</Button>
        </span>} />
    </SurfaceCard>}

    {preview && <SurfaceCard padding="md">
      <Text as="h3" size="heading">导入预览</Text>
      <Text size="meta" tone="muted">将导入 {preview.plan.apply.length} 个，跳过 {preview.plan.skip.length} 个（本地更新或跨游戏）。</Text>
      <div className="settingsChips">
        <Button color="primary" loading={busy === 'import'} disabled={Boolean(busy) || !preview.plan.apply.length} onClick={confirmImport}>确认导入</Button>
        <Button fill="outline" disabled={Boolean(busy)} onClick={() => setPreview(null)}>取消</Button>
      </div>
    </SurfaceCard>}

    {report?.failed?.length > 0 && <SurfaceCard padding="md">
      <Text as="h3" size="heading" tone="warning">部分槽位失败</Text>
      {report.failed.map(({ slot, error: why }) => <Text key={`${slot.platform}:${slot.gameKey}:${slot.slot}`} size="meta" tone="danger">{slot.slot}：{why}</Text>)}
    </SurfaceCard>}

    {error && <StateView state="error" title="备份操作失败" description={error} />}
    {notice && <Text className="saveCenterNotice" role="status" tone="accent">{notice}</Text>}
  </div>
}