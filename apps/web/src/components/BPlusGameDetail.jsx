import { useEffect, useState } from 'react'
import { Button, Toast } from 'antd-mobile'
import { j2meStorageId } from '../continue-playing.js'
import { isFavorite, toggleFavorite } from '../favorites.js'
import { NOTE_MAX, readNote, writeNote } from '../notes.js'
import { addGameToCollection, listCollections } from '../collections.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { useNativeBack } from '../native-back.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { Text } from './Text.js'
import '../bplus.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: 'HTML5', libretro: '经典主机', 'local-revival': 'MRP' }
const SAVE_PLATFORM = { j2me: 'j2me', maopao: 'mrp', flash: 'flash', html5: 'html5', libretro: 'libretro' }
const TONES = ['teal', 'coral', 'violet', 'lime', 'rose', 'amber']
const toneOf = (game) => {
  let hash = 0
  for (const char of String(game?.name || game?.file || '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return TONES[hash % TONES.length]
}
const sizeText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** B+ game detail: full-bleed hero, one primary action, save slots below. */
export function BPlusGameDetail({ game, onPlay, onBack, onOpenSaves }) {
  useNativeBack(true, onBack, { escape: true })
  const [rows, setRows] = useState(null)
  const [tab, setTab] = useState('intro')
  const [favorite, setFavorite] = useState(() => isFavorite(game))
  const [note, setNote] = useState(() => readNote(game))
  const [draft, setDraft] = useState(() => readNote(game))
  const platform = SAVE_PLATFORM[game.kind] || game.kind
  const gameKey = game.kind === 'j2me' ? j2meStorageId(game.file) : game.kind === 'maopao' ? `mrp:${game.file}` : game.kind === 'flash' ? `flash:${game.file}` : game.file
  useEffect(() => {
    let alive = true
    createSaveLibraryCatalog().list({ platform, gameKey }).then((list) => { if (alive) setRows(list) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [platform, gameKey])
  return <div className="bplusGameDetail">
    <header className="bplusGameDetailBar">
      <button type="button" onClick={onBack} aria-label="返回">‹</button>
      <span>游戏详情</span>
      <span />
    </header>
    <div className={`bplusDetailHero tone-${toneOf(game)}`}>
      <span className="bplusDetailArt" aria-hidden="true">{game.iconUrl ? <img src={game.iconUrl} alt="" /> : <b>{Array.from(String(game.name || '游'))[0]}</b>}</span>
      <Text size="label" tone="accent">{PLATFORM_LABEL[game.kind] || game.kind}</Text>
      <h2>{game.name}</h2>
      <Text size="meta" tone="muted">{[game.vendor, game.size ? sizeText(game.size) : '', game.local ? '本机' : '在线'].filter(Boolean).join(' · ')}</Text>
      <div className="bplusDetailActions">
        <Button color="primary" onClick={() => onPlay?.(game)}>{rows?.length ? '继续游戏' : '开始游戏'}</Button>
        <Button fill="outline" aria-pressed={favorite} onClick={() => setFavorite(toggleFavorite(game))}>{favorite ? '已收藏' : '想玩'}</Button>
        <Button fill="outline" onClick={onOpenSaves}>存档中心</Button>
      </div>
    </div>
    <div className="bplusDetailTabs" role="group" aria-label="详情分栏">
      {[['intro', '简介'], ['saves', `存档${rows?.length ? ` (${rows.length})` : ''}`], ['notes', '笔记'], ['ops', '操作']].map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? 'isActive' : ''} onClick={() => setTab(id)}>{label}</button>)}
    </div>

    {tab === 'intro' && <section className="bplusDetailSection">
      <h3>简介</h3>
      <Text tone="muted">{game.desc || '经典老游戏，打开就能玩。'}</Text>
      <dl className="bplusDetailMeta">
        <div><dt>平台</dt><dd>{PLATFORM_LABEL[game.kind] || game.kind}</dd></div>
        <div><dt>大小</dt><dd>{sizeText(game.size)}</dd></div>
        <div><dt>来源</dt><dd>{game.local ? '本机' : '在线目录'}</dd></div>
      </dl>
    </section>}

    {tab === 'saves' && <section className="bplusDetailSection">
      <header className="bplusDetailSectionHead"><h3>存档</h3><button type="button" onClick={onOpenSaves}>全部 ›</button></header>
      {rows === null ? <Text size="meta" tone="muted">读取中…</Text> : rows.length ? rows.map((row) => <div className="bplusSaveRow" key={`${row.platform}:${row.id}`}>
        <span className={`bplusRecentArt tone-${toneOf(game)}`} aria-hidden="true">存</span>
        <span><b>{row.slot}</b><small>{flashSaveStamp(row.at)} · {row.kind === 'auto' ? '自动' : '手动'}</small></span>
      </div>) : <Text size="meta" tone="muted">还没有这个游戏的存档。</Text>}
    </section>}

    {tab === 'notes' && <section className="bplusDetailSection">
      <h3>我的笔记</h3>
      <Text size="meta" tone="muted">攻略、通关进度或想记住的事；只保存在本机，最多 {NOTE_MAX} 字。</Text>
      <textarea className="bplusNoteInput" value={draft} maxLength={NOTE_MAX} rows={6} placeholder="例如：第三关先拿钥匙，再回到入口。"
        onChange={(event) => setDraft(event.target.value)} aria-label="游戏笔记" />
      <div className="settingsChips">
        <Button size="small" color="primary" onClick={() => {
          const saved = writeNote(game, draft)
          setNote(saved)
          setDraft(saved)
          Toast.show({ content: saved ? '笔记已保存' : '空笔记已删除' })
        }}>保存笔记</Button>
        {note && <Button size="small" fill="none" onClick={() => { writeNote(game, ''); setNote(''); setDraft(''); Toast.show({ content: '笔记已删除' }) }}>删除</Button>}
      </div>
      {note && <Text size="meta" tone="muted">已保存 {Array.from(note).length} 字。</Text>}
    </section>}

    {tab === 'ops' && <section className="bplusDetailSection">
      <h3>加入合集</h3>
      {listCollections().length ? <div className="settingsChips">
        {listCollections().map((collection) => <Button key={collection.id} size="small" fill="outline" onClick={() => {
          const result = addGameToCollection(collection.id, game)
          Toast.show({ content: result.ok ? `已加入「${collection.name}」` : result.error })
        }}>{collection.name}</Button>)}
      </div> : <Text size="meta" tone="muted">还没有合集。到「我的 → 合集」创建后，这里就能加入。</Text>}
      <h3>操作</h3>
      <dl className="bplusDetailMeta">
        <div><dt>运行方式</dt><dd>点开即玩</dd></div>
        <div><dt>输入</dt><dd>屏幕键盘 / 实体手柄</dd></div>
        <div><dt>存档</dt><dd>本机存档中心</dd></div>
      </dl>
    </section>}
  </div>
}