import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { applyAppSettings, readAppSettings } from '../app-settings.js'
import { applySaveImport, planSaveImport } from '../save-catalog.js'
import { createSavePackage, parseSavePackage, savePackageFileName } from '../save-package.js'
import { createdSlots, rollbackImportSnapshot } from '../save-import.js'
import { latestImportSnapshot, removeImportSnapshot, saveImportSnapshot } from '../save-snapshots.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { saveText } from '../local-backup.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { copyText } from '../clipboard.js'
import {
  cloudBackupAvailable, createCloudAccount, deleteCloudAccount, deleteCloudBackup, downloadCloudBackup, formatSyncCode,
  forgetStoredSyncCode, listCloudBackups, normalizeSyncCode, readStoredSyncCode, storeSyncCode, uploadCloudBackup,
} from '../cloud-backup.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const LAST_BACKUP = 'xiaochao.last-backup'
const readBackupStamp = () => { try { return Number(localStorage.getItem(LAST_BACKUP)) || 0 } catch { return 0 } }

/** L1 备份与恢复: one portable package for every runtime, a preview before writing, and the local rollback snapshot.
 *  Account cloud backup uses a sync code; this page reports what exists and never fakes a missing copy. */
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
  const [syncCode, setSyncCode] = useState(() => readStoredSyncCode())
  const [cloud, setCloud] = useState(null)
  const [cloudBusy, setCloudBusy] = useState('')
  const [cloudError, setCloudError] = useState('')
  const [cloudNotice, setCloudNotice] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [cloudArmed, setCloudArmed] = useState('')
  const cloudRun = useRef(0)
  const file = useRef(null)

  const refresh = () => catalog.current.list().then(setRows).catch((why) => { setRows([]); setError(why?.message || '无法读取存档') })
  useEffect(() => { refresh(); latestImportSnapshot().then(setSnapshot).catch(() => {}) }, [])
  useEffect(() => {
    cloudRun.current += 1
    if (!syncCode) { setCloud(null); return }
    setCloud(null)
    refreshCloud()
  }, [syncCode])

  const buildPackage = async (slots) => {
    const packed = []
    for (const slot of slots) packed.push(await catalog.current.exportSlot({ platform: slot.platform, gameKey: slot.gameKey, id: slot.id }))
    return createSavePackage({ slots: packed, settings: readAppSettings(), app: 'xiaochao', at: Date.now() })
  }

  async function refreshCloud() {
    if (!syncCode) return
    setCloudError('')
    const run = ++cloudRun.current
    try {
      const backups = await listCloudBackups(syncCode)
      if (run === cloudRun.current) { setCloud(backups); setCloudError('') }
    } catch (why) {
      if (run === cloudRun.current) { setCloud(null); setCloudError(why?.message || '无法读取云备份') }
    }
  }

  const createCloud = async () => {
    setCloudBusy('create')
    setCloudError('')
    try {
      const account = await createCloudAccount()
      storeSyncCode(account.code)
      setSyncCode(account.code)
      setCloud([])
      setCloudNotice('同步码已生成。请把它保存在安全的地方；它也是恢复云备份的唯一钥匙。')
    } catch (why) { setCloudError(why?.message || '无法生成同步码') } finally { setCloudBusy('') }
  }

  const connectCloud = async () => {
    const normalized = normalizeSyncCode(codeInput)
    if (!normalized) { setCloudError('同步码格式不正确，请检查后重试'); return }
    setCloudBusy('connect')
    setCloudError('')
    try {
      const backups = await listCloudBackups(normalized)
      storeSyncCode(normalized)
      setSyncCode(normalized)
      setCloud(backups)
      setCodeInput('')
      setCloudNotice(backups.length ? `已连接，云端有 ${backups.length} 份备份` : '已连接，云端还没有备份')
    } catch (why) { setCloudError(why?.message || '无法连接同步码') } finally { setCloudBusy('') }
  }

  const copyCloudCode = async () => {
    try {
      await copyText(formatSyncCode(syncCode))
      setCloudNotice('同步码已复制')
    } catch (why) { setCloudError(why?.message || '复制失败') }
  }

  const uploadCloud = async () => {
    if (!rows?.length) { setCloudError('还没有可上传的存档'); return }
    setCloudBusy('upload')
    setCloudError('')
    try {
      const pkg = await buildPackage(rows)
      await uploadCloudBackup(syncCode, pkg)
      await refreshCloud()
      setCloudNotice('已上传当前存档；云端保留最近 3 份')
    } catch (why) { setCloudError(why?.message || '上传失败') } finally { setCloudBusy('') }
  }

  const restoreCloud = async (backup) => {
    setCloudBusy(`restore:${backup.id}`)
    setCloudError('')
    try {
      const pkg = await downloadCloudBackup(syncCode, backup.id)
      const parsed = await parseSavePackage(JSON.stringify(pkg))
      const local = await catalog.current.list()
      setPreview({ pkg: parsed, plan: planSaveImport(parsed, local) })
      setCloudNotice('已下载云备份，确认导入前仍会显示覆盖预览')
    } catch (why) { setCloudError(why?.message || '下载云备份失败') } finally { setCloudBusy('') }
  }

  const removeCloud = async (backup) => {
    if (cloudArmed !== backup.id) { setCloudArmed(backup.id); setCloudNotice('再次点击「删除」确认'); return }
    setCloudArmed('')
    setCloudBusy(`remove:${backup.id}`)
    try {
      await deleteCloudBackup(syncCode, backup.id)
      await refreshCloud()
      setCloudNotice('云备份已删除')
    } catch (why) { setCloudError(why?.message || '删除云备份失败') } finally { setCloudBusy('') }
  }

  const disconnectCloud = () => {
    cloudRun.current += 1
    forgetStoredSyncCode()
    setSyncCode('')
    setCloud(null)
    setCloudError('')
    setCloudArmed('')
    setCloudNotice('已断开同步码；云端备份会在 90 天后自动清理')
  }

  const deleteCloud = async () => {
    if (cloudArmed !== 'account') { setCloudArmed('account'); setCloudNotice('再次点击确认删除云端全部备份'); return }
    setCloudArmed('')
    setCloudBusy('delete')
    try {
      await deleteCloudAccount(syncCode)
      cloudRun.current += 1
      forgetStoredSyncCode()
      setSyncCode('')
      setCloud(null)
      setCloudNotice('云端备份已删除，本机不再保存同步码')
    } catch (why) { setCloudError(why?.message || '删除云端失败') } finally { setCloudBusy('') }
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
    const pkg = preview.pkg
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
      const settingsApplied = applyAppSettings(pkg.settings)
      setReport(result)
      setPreview(null)
      setNotice((result.failed.length ? `导入完成：成功 ${result.applied.length}，失败 ${result.failed.length}` : `已导入 ${result.applied.length} 个存档槽`) + (settingsApplied ? '，主题与按键设置已应用' : ''))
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
  return <div className="settingsPage backupPage">
    <SurfaceCard padding="md" className="backupPanel">
      <div className="backupHead">
        <Text size="label" tone="accent">本机备份</Text>
        <Text as="h2" size="title">本机备份包</Text>
      </div>
      <Text size="meta" tone="muted" className="backupCopy">一个文件包含所有运行时的存档槽；导入前会显示将要覆盖的槽位，并保留回滚快照。</Text>
      <Text size="meta" tone="muted" className="backupStats">{rows === null ? '正在统计…' : `${rows.length} 个槽位 · ${total < 1024 * 1024 ? `${Math.max(1, Math.round(total / 1024))} KB` : `${(total / 1024 / 1024).toFixed(1)} MB`}${lastBackup ? ` · 上次备份 ${flashSaveStamp(lastBackup)}` : ''}`}</Text>
      <div className="backupActions">
        <Button color="primary" loading={busy === 'export'} disabled={Boolean(busy) || !rows?.length} onClick={exportAll}>导出备份包</Button>
        <Button fill="outline" loading={busy === 'read'} disabled={Boolean(busy)} onClick={() => file.current?.click()}>导入备份包</Button>
        <button type="button" className="backupTextLink" disabled={Boolean(busy)} onClick={onOpenSaves}>打开存档中心<span aria-hidden="true">›</span></button>
      </div>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={readFile} />
    </SurfaceCard>

    {cloudBackupAvailable() && <SurfaceCard padding="md" className="backupPanel">
      <div className="backupHead">
        <Text size="label" tone="accent">云备份</Text>
        <Text as="h2" size="title">同步码云备份</Text>
      </div>
      <Text size="meta" tone="muted" className="backupCopy">生成一个同步码，在另一台设备输入即可取回备份。同步码就是唯一钥匙，请妥善保存；云端保留最近 3 份，90 天后自动清理。</Text>
      {!syncCode ? <>
        <Text size="meta" tone="muted" className="backupCopy">不需要邮箱或密码。新设备输入旧同步码即可连接已有备份。</Text>
        {cloudError && <Text className="saveCenterError" role="alert" tone="danger">{cloudError}</Text>}
        <div className="backupPrimaryAction">
          <Button block color="primary" loading={cloudBusy === 'create'} disabled={Boolean(cloudBusy)} onClick={createCloud}>生成同步码</Button>
        </div>
        <div className="cloudJoin">
          <label className="cloudCodeField">
            <Text size="meta" tone="muted">已有同步码</Text>
            <input className="cloudCodeInput" value={codeInput} onChange={(event) => setCodeInput(event.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" spellCheck={false} />
          </label>
          <Button className="cloudJoinButton" fill="outline" loading={cloudBusy === 'connect'} disabled={Boolean(cloudBusy) || !codeInput.trim()} onClick={connectCloud}>连接</Button>
        </div>
      </> : <>
        <Text size="meta" tone="muted">当前同步码</Text>
        <Text as="code" className="cloudCode">{formatSyncCode(syncCode)}</Text>
        <div className="backupPrimaryAction">
          <Button block color="primary" loading={cloudBusy === 'upload'} disabled={Boolean(cloudBusy) || !rows?.length} onClick={uploadCloud}>上传当前存档</Button>
        </div>
        <div className="backupActionRow">
          <Button fill="outline" onClick={copyCloudCode}>复制同步码</Button>
          <Button fill="outline" disabled={Boolean(cloudBusy)} onClick={disconnectCloud}>断开</Button>
        </div>
        {cloud === null ? (cloudError ? <div className="cloudLoadError" role="alert">
          <Text size="meta" tone="danger">{cloudError}</Text>
          <div className="backupActionRow">
            <Button fill="outline" disabled={Boolean(cloudBusy)} onClick={refreshCloud}>重试</Button>
            <Button fill="outline" color="danger" onClick={disconnectCloud}>清除同步码</Button>
          </div>
        </div> : <Text size="meta" tone="muted">正在读取云端备份…</Text>) : cloud.length === 0 ? <Text size="meta" tone="muted">云端还没有备份</Text> : cloud.map((backup) => <ListRow key={backup.id} title={backup.name}
          subtitle={`${flashSaveStamp(backup.at)} · ${Math.max(1, Math.round(backup.bytes / 1024))} KB · ${backup.slots} 个槽位`} meta="云端"
          actions={<span className="downloadPageActions">
            <Button size="mini" fill="outline" loading={cloudBusy === `restore:${backup.id}`} disabled={Boolean(cloudBusy)} onClick={() => restoreCloud(backup)}>恢复</Button>
            <Button size="mini" fill="outline" color="danger" loading={cloudBusy === `remove:${backup.id}`} disabled={Boolean(cloudBusy)} onClick={() => removeCloud(backup)}>{cloudArmed === backup.id ? '确认删除' : '删除'}</Button>
          </span>} />)}
        <div className="backupDangerRow">
          <Button size="small" fill="none" color="danger" loading={cloudBusy === 'delete'} disabled={Boolean(cloudBusy)} onClick={deleteCloud}>{cloudArmed === 'account' ? '确认删除云端全部' : '删除云端并断开'}</Button>
        </div>
      </>}
      {cloudError && cloud !== null && <Text className="saveCenterError" role="alert" tone="danger">{cloudError}</Text>}
      {cloudNotice && <Text className="saveCenterNotice" role="status" tone="accent">{cloudNotice}</Text>}
    </SurfaceCard>}

    {snapshot && <SurfaceCard padding="none">
      <ListRow title="导入前快照" subtitle={flashSaveStamp(snapshot.at)} meta="可回滚"
        actions={<span className="downloadPageActions">
          <Button size="mini" fill="outline" loading={busy === 'rollback'} onClick={rollback}>回滚</Button>
          <Button size="mini" fill="outline" onClick={dismiss}>保留结果</Button>
        </span>} />
    </SurfaceCard>}

    {preview && <SurfaceCard padding="md" className="backupPanel">
      <Text as="h3" size="title">导入预览</Text>
      <Text size="meta" tone="muted" className="backupCopy">将导入 {preview.plan.apply.length} 个，跳过 {preview.plan.skip.length} 个（本地更新或跨游戏）。</Text>
      <div className="backupActionRow">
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