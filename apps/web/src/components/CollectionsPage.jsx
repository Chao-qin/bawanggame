import { Button, Toast } from 'antd-mobile'
import { useMemo, useState } from 'react'
import { addGameToCollection, collectionAsGame, createCollection, deleteCollection, getCollection, listCollections, removeGameFromCollection } from '../collections.js'
import { listFavorites } from '../favorites.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import { useConfirm } from './use-confirm.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: '网页', libretro: '经典主机' }
const itemKey = (item) => `${item.kind}:${item.local ? 'local' : 'server'}:${item.file}`

/** L1 合集: named local groups. Create from favourites here; a game detail can add itself to any collection. */
export function CollectionsPage({ id = '', onPlay, onOpen, onBackToList }) {
  const [collections, setCollections] = useState(() => listCollections())
  const [name, setName] = useState('')
  const [picked, setPicked] = useState(() => new Set())
  const [error, setError] = useState('')
  const confirm = useConfirm(true)
  const favorites = useMemo(() => listFavorites(), [])
  const refresh = () => setCollections(listCollections())
  const current = id ? getCollection(id) : null

  if (id) {
    if (!current) return <div className="settingsPage"><StateView state="empty" title="这个合集不存在" description="它可能已被删除。" /></div>
    return <div className="settingsPage">
      <SurfaceCard padding="md">
        <Text size="label" tone="accent">合集</Text>
        <Text as="h2" size="title">{current.name}</Text>
        <Text size="meta" tone="muted">{current.games.length} 款游戏 · 更新于 {flashSaveStamp(current.updatedAt)}</Text>
      </SurfaceCard>
      {current.games.length === 0
        ? <StateView state="empty" title="合集还是空的" description="在游戏详情的「操作」里，把它加入这个合集。" />
        : <SurfaceCard padding="none">
          {current.games.map((item) => <ListRow key={itemKey(item)} title={item.name}
            subtitle={`${PLATFORM_LABEL[item.kind] || item.kind} · ${item.local ? '本机' : '在线'}`}
            actions={<span className="settingsChips">
              <Button size="mini" color="primary" onClick={() => onPlay?.(collectionAsGame(item))}>打开</Button>
              <Button size="mini" fill="none" onClick={() => { removeGameFromCollection(current.id, item); refresh() }}>移出</Button>
            </span>} />)}
        </SurfaceCard>}
      <div className="settingsChips">
        <Button size="small" fill="outline" onClick={onBackToList}>全部合集</Button>
        <Button size="small" color="danger" fill="outline" onClick={async () => {
          if (!await confirm(`删除合集「${current.name}」？游戏和存档不受影响。`, '删除合集')) return
          deleteCollection(current.id)
          onBackToList?.()
        }}>删除合集</Button>
      </div>
    </div>
  }

  const toggle = (item) => {
    const key = itemKey(item)
    const next = new Set(picked)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setPicked(next)
  }
  const create = () => {
    const chosen = favorites.filter((item) => picked.has(itemKey(item)))
    const result = createCollection(name, chosen)
    if (!result.ok) { setError(result.error); return }
    setError('')
    setName('')
    setPicked(new Set())
    refresh()
    Toast.show({ content: `已创建「${result.collection.name}」` })
  }
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">合集</Text>
      <Text as="h2" size="title">把游戏分组</Text>
      <Text size="meta" tone="muted">例如「周末必玩」「通关清单」。只保存在本机，不影响游戏和存档。</Text>
      <label className="profileEditField">
        <span>合集名字</span>
        <input value={name} maxLength={20} placeholder="最多 20 个字" onChange={(event) => { setName(event.target.value); setError('') }} />
      </label>
      {error && <Text size="meta" tone="danger" role="alert">{error}</Text>}
      <Text size="meta" tone="muted">{favorites.length ? '从收藏里选择要放进这个合集的游戏：' : '还没有收藏。先在游戏详情点「想玩」，或直接创建空合集，再从游戏详情加入。'}</Text>
      {favorites.length > 0 && <div className="settingsChips">
        {favorites.map((item) => <Button key={itemKey(item)} size="small" fill={picked.has(itemKey(item)) ? 'solid' : 'outline'} color={picked.has(itemKey(item)) ? 'primary' : 'default'} onClick={() => toggle(item)}>{item.name}</Button>)}
      </div>}
      <div className="settingsChips">
        <Button size="small" color="primary" onClick={create}>创建合集</Button>
      </div>
    </SurfaceCard>

    {collections.length === 0
      ? <StateView state="empty" title="还没有合集" description="先给一组游戏起个名字，之后在游戏详情也能加入。" />
      : <SurfaceCard padding="none">
        {collections.map((item) => <ListRow key={item.id} title={item.name}
          subtitle={`${item.games.length} 款游戏 · 更新于 ${flashSaveStamp(item.updatedAt)}`}
          actions={<span className="settingsChips">
            <Button size="mini" fill="outline" onClick={() => onOpen?.(item.id)}>打开</Button>
            <Button size="mini" fill="none" onClick={async () => {
              if (!await confirm(`删除合集「${item.name}」？游戏和存档不受影响。`, '删除合集')) return
              deleteCollection(item.id)
              refresh()
            }}>删除</Button>
          </span>} />)}
      </SurfaceCard>}
  </div>
}