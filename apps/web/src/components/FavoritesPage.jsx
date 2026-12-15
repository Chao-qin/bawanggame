import { Button } from 'antd-mobile'
import { useState } from 'react'
import { favoriteAsGame, listFavorites, removeFavorite } from '../favorites.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: 'HTML5', libretro: '经典主机' }

/** L1 收藏与想玩: local bookmarks, newest first. A removed game stays listed until removed here. */
export function FavoritesPage({ onPlay }) {
  const [items, setItems] = useState(() => listFavorites())
  const drop = (item) => { removeFavorite(item); setItems(listFavorites()) }
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">收藏</Text>
      <Text as="h2" size="title">想玩的游戏</Text>
      <Text size="meta" tone="muted">在游戏详情点「想玩」就会出现在这里；只保存在本机，不影响存档。</Text>
    </SurfaceCard>

    {items.length === 0
      ? <StateView state="empty" icon={<span className="bplusFavoriteEmpty" aria-hidden="true">♡</span>} title="还没有想玩的游戏" description="打开一款游戏详情，点「想玩」，下次就不用再找。" />
      : <SurfaceCard padding="none">
        {items.map((item) => <ListRow key={`${item.kind}:${item.local ? 'local' : 'server'}:${item.file}`}
          title={item.name} subtitle={`${PLATFORM_LABEL[item.kind] || item.kind} · ${item.local ? '本机' : '在线'} · 收藏于 ${flashSaveStamp(item.addedAt)}`}
          actions={<span className="settingsChips">
            <Button size="mini" color="primary" onClick={() => onPlay?.(favoriteAsGame(item))}>打开</Button>
            <Button size="mini" fill="none" onClick={() => drop(item)}>移除</Button>
          </span>} />)}
      </SurfaceCard>}

    <Text size="meta" tone="muted">想玩只是书签；游戏被卸载后，书签仍在，重新安装即可继续。</Text>
  </div>
}