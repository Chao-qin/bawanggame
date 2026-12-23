import { memo, useMemo } from 'react'
import { recordPlay } from '../cloud.js'
import { gameKey, useServerGames } from '../lobby-data.js'
import { mrpBadges } from '../maopao.js'
import { StorePage } from './Stores.jsx'
import { StoreGameEntry } from './GameEntry.jsx'

const PLAYABLE = new Set(['maopao', 'html5'])

/** A playable platform catalogue shown in the same store page shell and masonry cards as the download stores. */
export const CatalogStore = memo(function CatalogStore({ kind, refresher, onPlay }) {
  const server = useServerGames(kind)
  const catalog = useMemo(() => ({
    games: server.games,
    loading: server.loading,
    loadingMore: false,
    error: server.error,
    moreError: null,
    hasMore: false,
    offline: !PLAYABLE.has(kind),
    pages: 1,
    total: server.games.length,
    refresh: server.refresh,
    loadMore: () => {},
  }), [kind, server.games, server.loading, server.error, server.refresh])
  const store = useMemo(() => ({ catalog, appliedQuery: '', query: '', setQuery: () => {}, search: () => {} }), [catalog])
  const installed = useMemo(() => ({ error: null, refresh: () => Promise.resolve(true) }), [])
  return <StorePage id={kind} refresher={refresher} store={store} installed={installed} layout="masonry">
    {(game) => <StoreGameEntry key={gameKey(game)}
      cover={{ src: game.iconUrl || undefined, fallback: game.name }}
      title={game.name}
      metadata={[kind === 'maopao' ? '冒泡游戏' : 'HTML5 小游戏', game.vendor, ...(kind === 'maopao' ? mrpBadges(game) : [])].filter(Boolean).join(' · ')}
      size={game.size}
      action={{ label: '启动', play: true, ready: true, onClick: () => { recordPlay(game); onPlay?.(game) }, disabled: false }} />}
  </StorePage>
})
