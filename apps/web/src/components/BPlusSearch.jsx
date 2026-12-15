import { useMemo, useState } from 'react'
import { SearchOutline } from 'antd-mobile-icons'
import { useNativeBack } from '../native-back.js'
import { BPlusCover, useBPlusGames } from './BPlusHome.jsx'
import { Text } from './Text.js'
import '../bplus.css'

const RECENT_KEY = 'xiaochao.search.recent'
const readRecent = () => {
  try {
    const rows = JSON.parse(globalThis.localStorage?.getItem(RECENT_KEY) || '[]')
    return Array.isArray(rows) ? rows.filter((row) => typeof row === 'string').slice(0, 6) : []
  } catch { return [] }
}

/** B+ global search: one field across every platform, recent terms, cover results. */
export function BPlusSearch({ onPlay, onBack }) {
  const games = useBPlusGames()
  useNativeBack(true, onBack, { escape: true })
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState(readRecent)
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return (games || []).slice(0, 12)
    return (games || []).filter((game) => `${game.name} ${game.vendor || ''} ${game.file}`.toLowerCase().includes(needle)).slice(0, 30)
  }, [games, query])
  const remember = (term) => {
    const value = term.trim()
    if (!value) return
    const next = [value, ...recent.filter((item) => item !== value)].slice(0, 6)
    setRecent(next)
    try { globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(next)) } catch {}
  }
  const play = (game) => { remember(query); onPlay?.(game) }
  return <div className="bplusSearchPage">
    <header className="bplusSearchBar">
      <button type="button" className="bplusSearchBack" onClick={onBack} aria-label="返回">‹</button>
      <label className="bplusSearchField"><SearchOutline aria-hidden="true" /><input autoFocus aria-label="搜索游戏名或厂商" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && results[0]) { remember(query); play(results[0]) } }} placeholder="搜索游戏名或厂商" />{query && <button type="button" className="bplusSearchClear" onClick={() => setQuery('')} aria-label="清空搜索">×</button>}</label>
      <button type="button" className="bplusSearchCancel" onClick={onBack}>取消</button>
    </header>
    {!query.trim() && recent.length > 0 && <section className="bplusRecentSearches">
      <Text size="label" tone="muted">最近搜索</Text>
      <div>{recent.map((term) => <button key={term} type="button" onClick={() => setQuery(term)}>{term}</button>)}</div>
    </section>}
    <Text size="meta" tone="muted">{query.trim() ? `找到 ${results.length} 款` : '热门游戏'}</Text>
    {games === null ? <div className="bplusSkeletonRow" /> : results.length ? <div className="bplusSearchGrid">
      {results.map((game, index) => <BPlusCover key={`${game.kind}:${game.file}`} game={game} index={index} onPlay={play} />)}
    </div> : <div className="bplusSearchEmpty"><b>没有找到「{query.trim()}」</b><span>换个游戏名或厂商再试。</span></div>}
  </div>
}