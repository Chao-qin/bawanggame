import { RefreshablePane } from './RefreshablePane.jsx'
import { Button } from 'antd-mobile'
import { FolderOutline } from 'antd-mobile-icons'
import { useEffect, useRef, useState } from 'react'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { applyAppSettings, readAppSettings } from '../app-settings.js'
import { applySaveImport, planSaveImport } from '../save-catalog.js'
import { createSavePackage, parseSavePackage, savePackageFileName } from '../save-package.js'
import { createdSlots, rollbackImportSnapshot } from '../save-import.js'
import { latestImportSnapshot, removeImportSnapshot, saveImportSnapshot } from '../save-snapshots.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { gameMissing, groupMissing, installedGameKeys } from '../save-orphans.js'
import { saveText } from '../local-backup.js'
import { countSaveMeta, exportSaveMeta, getSaveMeta, importSaveMeta, setSaveMeta } from '../save-meta.js'
import { useBPlusGames } from './BPlusHome.jsx'
import { resolveGameForSave } from '../continue-playing.js'
import { Text } from './Text.js'
import { StateView } from './StateView.js'
import './save-center.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const secondsStamp = (at) => {
  const date = new Date(at)
  const now = new Date()
  const two = (value) => String(value).padStart(2, '0')
  const time = `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000)
  if (days === 0) return `今天 ${time}`
  if (days === 1) return `昨天 ${time}`
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${time}`
}
const bytesText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function groupRows(rows) {
  const groups = new Map()
  for (const row of rows) {
    const key = `${row.platform}\n${row.gameKey}`
    if (!groups.has(key)) groups.set(key, { platform: row.platform, gameKey: row.gameKey, gameName: row.gameName, rows: [] })
    groups.get(key).rows.push(row)
  }
  return [...groups.values()]
}

/** V2 存档中心: every runtime's slots in one list, one portable package, import preview and rollback. */
export function SaveCenterPage({ deep = null }) {
  const catalog = useRef(null)
  if (!catalog.current) catalog.current = createSaveLibraryCatalog()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [capacity, setCapacity] = useState(null)
  const [installed, setInstalled] = useState(null)
  const [preview, setPreview] = useState(null)
  const [snapshot, setSnapshot] = useState(null)
  const [report, setReport] = useState(null)
  const [filter, setFilter] = useState('all')
  const [armed, setArmed] = useState('')
  const games = useBPlusGames()
  const alarm = useRef(true)
  const file = useRef(null)
  useEffect(() => () => { alarm.current = false }, [])

  const refresh = async () => {
    try {
      const list = await catalog.current.list()
      if (alarm.current) { setRows(list); setError('') }
      return true
    } catch (err) {
      if (alarm.current) { setRows((current) => current ?? []); setError(err?.message || '无法读取存档') }
      return false
    }
  }
  useEffect(() => {
    refresh()
    latestImportSnapshot().then((record) => { if (record && alarm.current) setSnapshot(record) }).catch(() => {})
    navigator.storage?.estimate?.().then((info) => { if (alarm.current) setCapacity(info) }).catch(() => {})
    installedGameKeys().then((keys) => { if (alarm.current) setInstalled(keys) }).catch(() => { if (alarm.current) setInstalled(new Set()) })
    // Only once: the catalogue instance is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const run = async (key, action) => {
    if (busy) return
    setBusy(key)
    setError('')
    setNotice('')
    try {
      await action()
      await refresh()
    } catch (err) {
      setError(err?.message || '操作失败')
    } finally {
      setBusy('')
    }
  }

  const buildPackage = async (slots) => {
    const packageSlots = []
    for (const slot of slots) packageSlots.push(await catalog.current.exportSlot({ platform: slot.platform, gameKey: slot.gameKey, id: slot.id }))
    return createSavePackage({ slots: packageSlots, profile: { saveMeta: exportSaveMeta() }, settings: readAppSettings(), app: 'xiaochao', at: Date.now() })
  }

  const exportSlots = async (slots, name) => {
    const pkg = await buildPackage(slots)
    await saveText(JSON.stringify(pkg), name || savePackageFileName(pkg.createdAt))
    return pkg
  }

  const exportAll = () => run('export-all', async () => {
    if (!shownRows.length) throw new Error('还没有可导出的存档')
    await exportSlots(shownRows)
    setNotice(`已导出 ${shownRows.length} 个存档槽`)
  })

  const exportOne = (row) => run(`export:${row.id}`, async () => {
    await exportSlots([row], savePackageFileName(Date.now()))
    setNotice(`已导出「${row.slot}」`)
  })

  const pickFile = () => file.current?.click()

  const readFile = async (event) => {
    const picked = event.target.files?.[0]
    event.target.value = ''
    if (!picked) return
    setBusy('read')
    setError('')
    setPreview(null)
    setReport(null)
    try {
      const pkg = await parseSavePackage(await picked.text())
      const local = await catalog.current.list()
      const plan = planSaveImport(pkg, local)
      const marks = countSaveMeta(pkg.profile?.saveMeta)
      setPreview({ pkg, plan, marks })
      setNotice(`读取到 ${pkg.slots.length} 个存档槽，准备导入 ${plan.apply.length} 个${marks ? `，可合并 ${marks} 个星标/标签` : ''}`)
    } catch (err) {
      setError(err?.message || '无法读取存档包')
    } finally {
      setBusy('')
    }
  }

  const confirmImport = () => run('import', async () => {
    if (!preview) return
    const pkg = preview.pkg
    const result = preview.plan.apply.length ? await applySaveImport(preview.plan, {
      catalog: catalog.current,
      beforeApply: async (plan) => {
        const localSlots = plan.apply.map((item) => item.local).filter(Boolean)
        // New slots have no pre-import state to restore, so rollback removes them by identity; existing slots are
        // restored from this package. Both parts are saved even when one of them is empty.
        const pkg = localSlots.length ? await buildPackage(localSlots) : null
        const record = await saveImportSnapshot(pkg, { created: createdSlots(plan) })
        setSnapshot(record)
      },
    }) : { applied: [], failed: [] }
    const settingsApplied = applyAppSettings(pkg.settings)
    const marks = importSaveMeta(pkg.profile?.saveMeta)
    setReport(result)
    setPreview(null)
    setNotice((result.failed.length
      ? `导入完成：成功 ${result.applied.length}，失败 ${result.failed.length}`
      : result.applied.length ? `已导入 ${result.applied.length} 个存档槽` : '存档槽都已是最新') + (marks ? `，合并 ${marks} 个星标/标签` : '') + (settingsApplied ? '，主题与按键设置已应用' : ''))
  })

  const rollback = () => run('rollback', async () => {
    if (!snapshot) return
    await rollbackImportSnapshot(snapshot, catalog.current)
    await removeImportSnapshot(snapshot.id)
    setSnapshot(null)
    setNotice('已回滚到操作前快照')
  })

  const dismissSnapshot = () => run('dismiss-snapshot', async () => {
    if (!snapshot) return
    await removeImportSnapshot(snapshot.id)
    setSnapshot(null)
    setNotice('已保留本次导入结果')
  })

  const restore = (row) => run(`restore:${row.id}`, async () => {
    // A read is destructive: keep the slot's current payload as a rollback point first.
    const payload = await catalog.current.exportSlot({ platform: row.platform, gameKey: row.gameKey, id: row.id })
    const pkg = await createSavePackage({ slots: [payload], profile: { saveMeta: exportSaveMeta() }, settings: readAppSettings(), app: 'xiaochao', at: Date.now() })
    const record = await saveImportSnapshot(pkg)
    setSnapshot(record)
    await catalog.current.restore({ platform: row.platform, id: row.id })
    setNotice(`「${row.slot}」将在下次启动游戏时恢复；已保存读档前快照`)
  })

  const canCopy = (row) => row.capabilities?.includes('copy') || (row.capabilities?.includes('export') && row.capabilities?.includes('import'))

  const copy = (row) => run(`copy:${row.id}`, async () => {
    const meta = getSaveMeta(row)
    let name = ''
    if (row.capabilities?.includes('copy')) {
      const created = await catalog.current.copy({ platform: row.platform, id: row.id })
      name = created?.name || created?.slot || (typeof created === 'string' ? created : '副本')
    } else {
      if (!row.capabilities?.includes('export') || !row.capabilities?.includes('import')) throw new Error('这个运行时不能复制存档')
      const payload = await catalog.current.exportSlot({ platform: row.platform, gameKey: row.gameKey, id: row.id })
      const created = await catalog.current.importSlot({ platform: row.platform, gameKey: row.gameKey, payload, name: `${row.slot} 副本`, replace: false })
      name = created?.name || created?.slot || (typeof created === 'string' ? created : `${row.slot} 副本`)
    }
    // A branch keeps the milestone it was copied from; deleting either side does not touch the other.
    if (meta.starred || meta.tag) setSaveMeta({ platform: row.platform, gameKey: row.gameKey, slot: name }, meta)
    setNotice(`已复制为「${name}」`)
  })

  const remove = (row) => {
    if (armed !== row.id) { setArmed(row.id); return }
    setArmed('')
    return run(`remove:${row.id}`, async () => {
      await catalog.current.remove({ platform: row.platform, id: row.id })
      setNotice(`已删除「${row.slot}」`)
    })
  }

  const orphanCount = (rows || []).filter((row) => gameMissing(row.platform, row.gameKey, installed) === true).length
  const shownRows = (rows || []).filter((row) => {
    if (filter === 'orphan' && gameMissing(row.platform, row.gameKey, installed) !== true) return false
    else if (filter !== 'all' && filter !== 'orphan' && row.kind !== filter) return false
    if (!deep?.platform) return true
    if (row.platform !== deep.platform) return false
    if (deep.gameKey && row.gameKey !== deep.gameKey) return false
    if (deep.slot && row.slot !== deep.slot) return false
    return true
  })
  const groups = groupRows(shownRows).map((group) => ({ ...group, orphan: groupMissing(group, installed) }))
  return <RefreshablePane onRefresh={refresh}><div className="saveCenter">
    <section className="saveCenterIntro">
      {capacity && <div className="saveStorageCard">
        <div className="saveStorageRing" style={{ '--save-pct': `${Math.min(100, Math.max(1, Math.round((capacity.usage / Math.max(1, capacity.quota)) * 100)))}%` }}><b>{Math.min(100, Math.max(1, Math.round((capacity.usage / Math.max(1, capacity.quota)) * 100)))}%</b></div>
        <div className="saveStorageText"><b>站点存储占用</b><span>{bytesText(capacity.usage)} / {bytesText(capacity.quota)}</span><small>{rows?.length ?? 0} 个槽 · 含站点缓存，随站点数据清除</small></div>
      </div>}
      <Text tone="muted">导出包会保留每个槽位里的多个文件；导入前会先比较时间，旧包不会覆盖更新的进度。</Text>
      {orphanCount > 0 && <Text size="meta" tone="warning">有 {orphanCount} 个槽位的游戏已不在本机：仍可导出、删除或恢复到同一游戏的新安装。</Text>}
      <div className="saveTabs" role="group" aria-label="存档筛选">
        {[['all', '全部'], ['auto', '自动'], ['manual', '手动'], ['orphan', `游戏不在本机${orphanCount ? ` (${orphanCount})` : ''}`]].map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? 'isActive' : ''} onClick={() => setFilter(id)}>{label}</button>)}
      </div>
    </section>

    <div className="saveCenterToolbar">
      <Button color="primary" disabled={Boolean(busy) || !shownRows.length} loading={busy === 'export-all'} onClick={exportAll}>
        <Text as="span" weight={700}>导出全部</Text>
      </Button>
      <Button fill="outline" disabled={Boolean(busy)} loading={busy === 'read'} onClick={pickFile}>
        <Text as="span" weight={700}>导入存档包</Text>
      </Button>
      <input ref={file} className="saveCenterFile" type="file" accept=".json,application/json" onChange={readFile} />
    </div>

    {error && <Text className="saveCenterError" role="alert" tone="danger">{error}</Text>}
    {notice && <Text className="saveCenterNotice" role="status" tone="accent">{notice}</Text>}

    {snapshot && <section className="saveCenterPreview saveCenterSnapshot">
      <Text as="h3" size="heading">操作前快照</Text>
      <Text size="meta" tone="muted">
        {flashSaveStamp(snapshot.at)} 的导入或读档前状态。操作如果中断或结果不对，可以回滚；保留则删除这份快照。
      </Text>
      <div className="saveCenterPreviewActions">
        <Button color="danger" fill="outline" disabled={Boolean(busy)} loading={busy === 'rollback'} onClick={rollback}>
          <Text as="span" weight={700}>回滚</Text>
        </Button>
        <Button fill="outline" disabled={Boolean(busy)} loading={busy === 'dismiss-snapshot'} onClick={dismissSnapshot}>
          <Text as="span">保留本次结果</Text>
        </Button>
      </div>
    </section>}

    {preview && <section className="saveCenterPreview">
      <Text as="h3" size="heading">导入预览</Text>
      <Text size="meta" tone="muted">共 {preview.plan.report.total} 槽 · 导入 {preview.plan.report.apply}（覆盖 {preview.plan.report.overwrite}） · 跳过 {preview.plan.report.skip}（较新 {preview.plan.report.newer} / 其他游戏 {preview.plan.report.crossGame}）</Text>
      {preview.marks > 0 && <Text size="meta" tone="muted">存档包带 {preview.marks} 个星标/标签，标签只合并不覆盖较新的本机标记。</Text>}
      {preview.plan.apply.length > 0 && <div className="saveCenterPreviewList">
        {preview.plan.apply.slice(0, 8).map(({ slot }) => <Text key={`${slot.platform}:${slot.gameKey}:${slot.slot}`} size="meta">
          {PLATFORM_LABEL[slot.platform] || slot.platform} · {slot.gameName} · {slot.slot} · {flashSaveStamp(slot.at)}
        </Text>)}
      </div>}
      <div className="saveCenterPreviewActions">
        <Button color="primary" disabled={Boolean(busy) || (!preview.plan.apply.length && !preview.marks)} loading={busy === 'import'} onClick={confirmImport}>
          <Text as="span" weight={700}>{preview.plan.apply.length ? '确认导入' : '合并标签'}</Text>
        </Button>
        <Button fill="outline" disabled={Boolean(busy)} onClick={() => setPreview(null)}>
          <Text as="span">取消</Text>
        </Button>
      </div>
    </section>}

    {report?.failed?.length > 0 && <section className="saveCenterPreview">
      <Text as="h3" size="heading" tone="warning">部分槽位失败</Text>
      {report.failed.map(({ slot, error: why }) => <Text key={`${slot.platform}:${slot.gameKey}:${slot.slot}`} size="meta" tone="danger">
        {slot.gameName} · {slot.slot}：{why}
      </Text>)}
    </section>}

    {rows === null ? <Text tone="muted">读取中…</Text> : shownRows.length === 0 ? <StateView
      state="empty"
      icon={<FolderOutline />}
      title={deep?.slot ? '这个存档不存在' : '还没有存档'}
      description={deep?.slot ? '它可能已被删除或属于另一台设备。' : '在游戏里保存一次进度，槽位就会出现在这里。'}
    /> : groups.map((group) => {
      const game = resolveGameForSave({ platform: group.platform, gameKey: group.gameKey }, games || [])
      return <section className={`saveCenterGame${group.orphan ? ' isOrphan' : ''}`} key={`${group.platform}\n${group.gameKey}`}>
      <header className="saveCenterGameHead">
        <span className="saveCenterGameArt" aria-hidden="true">
          {game?.iconUrl ? <img src={game.iconUrl} alt="" loading="lazy" /> : <b>{Array.from(group.gameName || group.gameKey)[0]}</b>}
        </span>
        <div className="saveCenterGameId">
          <a className="saveCenterGameName" href={`#/saves/${group.platform}/${encodeURIComponent(group.gameKey)}`}>{game?.name || group.gameName || group.gameKey}</a>
          <small>{PLATFORM_LABEL[group.platform] || group.platform} · {group.rows.length} 个槽位{group.orphan ? ' · 游戏不在本机' : ''}</small>
        </div>
        <Button className="saveCenterGroupExport" size="small" fill="outline" disabled={Boolean(busy)} onClick={() => run(`export-game:${group.gameKey}`, async () => {
          await exportSlots(group.rows, savePackageFileName(Date.now()))
          setNotice(`已导出 ${group.rows.length} 个存档槽`)
        })}>
          <Text as="span" size="meta">导出这组</Text>
        </Button>
      </header>
      {group.rows.map((row) => <article className="saveCenterRow" key={`${row.platform}:${row.id}`}>
        <div className="saveCenterInfo">
          <a className="saveCenterSlot" href={`#/saves/${row.platform}/${encodeURIComponent(row.gameKey)}/${encodeURIComponent(row.slot)}`}>
            <b>{row.kind === 'auto' ? '自动备份' : '手动存档'}</b>
            <span>{secondsStamp(row.at)}</span>
            {(() => { const meta = getSaveMeta(row); return <>{meta.starred && <em aria-label="已收藏">★</em>}{meta.tag && <em className="saveCenterTag">{meta.tag}</em>}</> })()}
          </a>
          <small>{bytesText(row.bytes)} · {row.fileCount} 个文件{row.kind === 'auto' ? '' : ' · 手动保存'}</small>
        </div>
        <div className="saveCenterActions">
          {row.capabilities?.includes('restore') && <Button className="saveCenterRestore" size="small" disabled={Boolean(busy)} loading={busy === `restore:${row.id}`} onClick={() => restore(row)}>
            <Text as="span" size="meta">恢复</Text>
          </Button>}
          {canCopy(row) && <Button className="saveCenterAction" size="small" fill="none" disabled={Boolean(busy)} onClick={() => copy(row)}>
            <Text as="span" size="meta">复制</Text>
          </Button>}
          <Button className="saveCenterAction" size="small" fill="none" disabled={Boolean(busy)} onClick={() => exportOne(row)}>
            <Text as="span" size="meta">导出</Text>
          </Button>
          <Button className="saveCenterAction" size="small" fill="none" color={armed === row.id ? 'danger' : 'default'} disabled={Boolean(busy)} onClick={() => remove(row)}>
            <Text as="span" size="meta">{armed === row.id ? '确认删除' : '删除'}</Text>
          </Button>
        </div>
      </article>)}
    </section>})}
  </div></RefreshablePane>
}