import { Button, Toast } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { gameMissing, installedGameKeys } from '../save-orphans.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { getSaveMeta, saveMetaKey, setSaveMeta } from '../save-meta.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const bytesText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** L2 游戏详情: one game's slots as a timeline, with local milestone stars/tags and a metadata-only comparison. */
export function GameDetailPage({ platform, gameKey, onOpenSaves }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [installed, setInstalled] = useState(null)
  const [metaVersion, setMetaVersion] = useState(0)
  const [selectedKey, setSelectedKey] = useState('')
  const [tagDraft, setTagDraft] = useState('')
  const [compare, setCompare] = useState(false)
  const valid = Boolean(platform && gameKey)
  useEffect(() => {
    let alive = true
    if (!valid) { setRows([]); return () => { alive = false } }
    createSaveLibraryCatalog().list({ platform, gameKey })
      .then((list) => { if (alive) setRows(list) })
      .catch((why) => { if (alive) { setRows([]); setError(why?.message || '无法读取存档') } })
    installedGameKeys().then((keys) => { if (alive) setInstalled(keys) }).catch(() => { if (alive) setInstalled(new Set()) })
    return () => { alive = false }
  }, [platform, gameKey, valid])

  const timeline = useMemo(() => (rows || []).slice().sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)), [rows])
  const name = rows?.[0]?.gameName || gameKey
  const newest = timeline[0]
  const oldest = timeline[timeline.length - 1]
  const bytes = (rows || []).reduce((total, row) => total + (Number(row.bytes) || 0), 0)
  const selected = timeline.find((row) => saveMetaKey(row) === selectedKey) || null
  const pickTag = (row) => {
    setSelectedKey(saveMetaKey(row))
    setTagDraft(getSaveMeta(row).tag)
  }
  const toggleStar = (row) => {
    const meta = getSaveMeta(row)
    setSaveMeta(row, { starred: !meta.starred })
    setMetaVersion((value) => value + 1)
    Toast.show({ content: meta.starred ? '已取消星标' : '已标记里程碑' })
  }
  const saveTag = () => {
    if (!selected) return
    setSaveMeta(selected, { tag: tagDraft })
    setMetaVersion((value) => value + 1)
    setSelectedKey('')
    Toast.show({ content: tagDraft.trim() ? '标签已保存' : '标签已清除' })
  }

  if (!valid) return <div className="settingsPage"><StateView state="error" title="游戏链接不完整" description="这个地址没有平台和游戏标识，请从存档中心重新进入。" /></div>
  return <div className="settingsPage bplusDetail">
    <div className="bplusDetailHero">
      <Text size="label" tone="accent">{PLATFORM_LABEL[platform] || platform}</Text>
      <h2>{name}</h2>
      <Text size="meta" tone="muted">{rows === null ? '读取中…' : `${rows.length} 个存档槽 · ${bytesText(bytes)}${newest ? ` · 最近 ${flashSaveStamp(newest.at)}` : ''}`}</Text>
      <div className="settingsChips">
        <Button size="small" color="primary" onClick={onOpenSaves}>打开存档中心</Button>
      </div>
    </div>

    {error && <StateView state="error" title="读取失败" description={error} />}
    {rows !== null && rows.length === 0 && <StateView state="empty" title="还没有这个游戏的存档" description="在游戏里保存一次进度，槽位就会出现在这里。" />}
    {rows !== null && rows.length > 0 && <SurfaceCard padding="md">
      <div className="saveTimelineHead">
        <Text as="h3" size="heading">槽位时间轴</Text>
        {timeline.length > 1 && <Button size="mini" fill="none" onClick={() => setCompare((value) => !value)}>{compare ? '收起对比' : '对比最早与最新'}</Button>}
      </div>
      <ol className="saveTimeline">
        {timeline.map((row) => {
          const orphan = gameMissing(row.platform, row.gameKey, installed) === true
          const meta = getSaveMeta(row)
          return <li className={`saveTimelineItem ${row.kind === 'auto' ? 'isAuto' : 'isManual'}${meta.starred ? ' isStarred' : ''}`} key={`${row.platform}:${row.id}`} data-meta={metaVersion}>
            <span className="saveTimelineDot" aria-hidden="true" />
            <div className="saveTimelineBody">
              <div className="saveTimelineTop"><b>{meta.starred ? '★ ' : ''}{row.slot}</b><span>{flashSaveStamp(row.at)}</span></div>
              <small>{row.kind === 'auto' ? '自动备份' : '手动存档'} · {bytesText(row.bytes)} · {row.fileCount || 1} 个文件{orphan ? ' · 游戏不在本机' : ''}{meta.tag ? ` · ${meta.tag}` : ''}</small>
              <span className="saveTimelineActions">
                <button type="button" className={`saveStar${meta.starred ? ' isOn' : ''}`} aria-label={`${meta.starred ? '取消星标' : '标记为里程碑'}：${row.slot}`} aria-pressed={meta.starred} onClick={() => toggleStar(row)}>★</button>
                <Button size="mini" fill="none" onClick={() => pickTag(row)}>标签</Button>
                <Button size="mini" fill="outline" onClick={() => { window.location.hash = `#/saves/${row.platform}/${encodeURIComponent(row.gameKey)}/${encodeURIComponent(row.slot)}` }}>查看</Button>
              </span>
            </div>
          </li>
        })}
      </ol>

      {selected && <div className="saveMetaEditor">
        <Text as="strong" size="body" weight={700}>标记「{selected.slot}」</Text>
        <div className="saveMetaEditorRow">
          <input value={tagDraft} maxLength={20} placeholder="例如：第三章 / BOSS 前" aria-label="存档标签" onChange={(event) => setTagDraft(event.target.value)} />
          <Button size="small" color="primary" onClick={saveTag}>保存标签</Button>
          <Button size="small" fill="none" onClick={() => setSelectedKey('')}>取消</Button>
        </div>
      </div>}

      {compare && timeline.length > 1 && <div className="saveCompare" role="table" aria-label="最早与最新存档对比">
        <div role="row"><span role="columnheader">对比</span><span role="columnheader">最新</span><span role="columnheader">最早</span></div>
        {[
          ['槽位', newest.slot, oldest.slot],
          ['时间', flashSaveStamp(newest.at), flashSaveStamp(oldest.at)],
          ['大小', bytesText(newest.bytes), bytesText(oldest.bytes)],
          ['类型', newest.kind === 'auto' ? '自动' : '手动', oldest.kind === 'auto' ? '自动' : '手动'],
          ['标签', getSaveMeta(newest).tag || '—', getSaveMeta(oldest).tag || '—'],
        ].map(([label, left, right]) => <div role="row" key={label}>
          <span role="cell">{label}</span><span role="cell">{left}</span><span role="cell">{right}</span>
        </div>)}
      </div>}
      <Text size="meta" tone="muted">只对比时间、大小与标签，不解析游戏内进度。星标和标签保存在本机，导出存档包时会一起携带。</Text>
    </SurfaceCard>}
  </div>
}