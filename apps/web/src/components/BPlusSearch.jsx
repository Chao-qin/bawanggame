import { useMemo, useState } from 'react'
import { SearchOutline } from 'antd-mobile-icons'
import { BPlusCover, useBPlusGames } from './BPlusHome.jsx'
import { Text } from './Text.js'
import '../bplus.css'

/** B+ global search: one field across every platform, cover results, no separate per-tab search. */
export function BPlusSearch({ onPlay, onBack }) {
  const games = useBPlusGames()
  const [query, setQuery] = useState('')
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return (games || []).slice(0, 12)
    return (games || []).filter((game) => `${game.name} ${game.vendor || ''} ${game.file}`.toLowerCase().includes(needle)).slice(0, 30)
  }, [games, query])
  return <div className="bplusSearchPage">
    <header className="bplusSearchBar">
      <button type="button" className="bplusSearchBack" onClick={onBack} aria-label="返回">‹</button>
      <label className="bplusSearchField"><SearchOutline aria-hidden="true" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索游戏名或厂商" /></label>
      <button type="button" className="bplusSearchCancel" onClick={onBack}>取消</button>
    </header>
    <Text size="meta" tone="muted">{query.trim() ? `找到 ${results.length} 款` : '热门游戏'}</Text>
    {games === null ? <div className="bplusSkeletonRow" /> : results.length ? <div className="bplusSearchGrid">
      {results.map((game, index) => <BPlusCover key={`${game.kind}:${game.file}`} game={game} index={index} onPlay={onPlay} />)}
    </div> : <div className="bplusSearchEmpty"><b>没有找到「{query.trim()}」</b><span>换个游戏名或厂商再试。</span></div>}
  </div>
}