import { useMemo, useState } from 'react'
import { SearchOutline } from 'antd-mobile-icons'
import { useNativeBack } from '../native-back.js'
import { deriveStoreSummary, searchGames, useStoreSearch } from '../global-search.js'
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

// 全部 answers "是本地还是商城"; the three others let the player cut straight to one place.
const SCOPES = [['all', '全部'], ['local', '本机'], ['online', '在线'], ['store', '商城']]
// The grid is a preview, not the catalogue: the count still says how many matched.
const SHOWN = 24

function SearchSection({ title, count, note, children }) {
  return <section className="searchSection">
    <header className="searchSectionHead">
      <h2>{title}<span>{count}</span></h2>
      {note && <p>{note}</p>}
    </header>
    {children}
  </section>
}

function ResultGrid({ games, onPlay, limit, onMore }) {
  const shown = games.slice(0, limit)
  return <>
    <div className="bplusSearchGrid">
      {shown.map((game, index) => <BPlusCover key={`${game.kind}:${game.file}`} game={game} index={index} onPlay={onPlay} />)}
    </div>
    {games.length > shown.length && (onMore
      ? <button type="button" className="searchMore" onClick={onMore}>查看全部 {games.length} 款</button>
      : <p className="searchNote">先显示前 {shown.length} 款，换个更准的关键词可以缩小范围。</p>)}
  </>
}

/** A store says how many it has, or only how far its pages go: the first page must never read as the total. */
const storeRowCount = (group) => group.total != null
  ? `${group.total} 款`
  : group.pages > 1 ? `首页 ${group.games.length} 款 · 共 ${group.pages} 页` : `${group.games.length} 款`

/** B+ global search: one field over this device, the platform catalogues and every store — each answer shown apart. */
export function BPlusSearch({ onPlay, onBack, onOpenStore, resume }) {
  const games = useBPlusGames()
  const [query, setQuery] = useState(resume?.query || '')
  const [scope, setScope] = useState(resume?.scope || 'all')
  const [recent, setRecent] = useState(readRecent)
  const matches = useMemo(() => searchGames(games, query), [games, query])
  const suggestions = useMemo(() => {
    const seen = new Set()
    const rows = []
    for (const game of [...(games || []).filter((item) => item.local === true), ...(games || [])]) {
      const name = String(game?.name || '').trim()
      if (!name || seen.has(name)) continue
      seen.add(name)
      rows.push(name)
      if (rows.length >= 8) break
    }
    return rows
  }, [games])
  const stores = useStoreSearch(query)
  const needle = query.trim()
  useNativeBack(true, onBack, { escape: true })
  const { pending: storePending, offline, count: storeCount, known: storeKnown, label: storeLabel } = deriveStoreSummary(stores, needle)
  const counts = { all: matches.local.length + matches.online.length + storeCount, local: matches.local.length, online: matches.online.length }
  const empty = Boolean(needle) && counts.all === 0 && offline && scope === 'all'
  const remember = (term) => {
    const value = term.trim()
    if (!value) return
    const next = [value, ...recent.filter((item) => item !== value)].slice(0, 6)
    setRecent(next)
    try { globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(next)) } catch {}
  }
  const clearRecent = () => {
    setRecent([])
    try { globalThis.localStorage?.removeItem(RECENT_KEY) } catch {}
  }
  const play = (game) => { remember(query); onPlay?.(game) }
  const openStore = (id) => {
    remember(query)
    onOpenStore?.(id, needle, { query, scope })
  }
  const shows = (id) => scope === 'all' || scope === id
  const scopeCount = (id) => id === 'store' ? storeLabel : id === 'all' && !storeKnown ? `${counts.all}+` : String(counts[id])
  return <div className="bplusSearchPage">
    <h1 className="uiVisuallyHidden">搜索</h1>
    <header className="bplusSearchBar">
      <button type="button" className="bplusSearchBack" onClick={onBack} aria-label="返回">‹</button>
      <div className="bplusSearchField"><SearchOutline aria-hidden="true" /><input autoFocus aria-label="搜索游戏名或厂商" value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          const only = [...matches.local, ...matches.online]
          if (only.length === 1) play(only[0])
          else remember(query)
        }}
        placeholder="搜索游戏名或厂商" />
        {query && <button type="button" className="bplusSearchClear" onClick={() => setQuery('')} aria-label="清空搜索">×</button>}
      </div>
      <button type="button" className="bplusSearchCancel" onClick={onBack}>取消</button>
    </header>

    <div className="searchScopes" role="group" aria-label="搜索范围">
      {SCOPES.map(([id, label]) => <button key={id} type="button" aria-pressed={scope === id}
        className={scope === id ? 'isActive' : ''} onClick={() => setScope(id)}>
        {label}{needle && (id === 'store' || id === 'all' || counts[id] > 0) && <b aria-hidden="true">{scopeCount(id)}</b>}
      </button>)}
    </div>

    {!needle && <div className="searchLanding">
      <section className="searchWelcome">
        <span className="searchWelcomeIcon" aria-hidden="true"><SearchOutline /></span>
        <div>
          <strong>搜索游戏、厂商或平台</strong>
          <p>搜索本机、在线目录与商城的游戏。</p>
        </div>
      </section>
      {recent.length > 0 && <section className="searchRecent">
        <div className="searchGroupHead"><Text size="label" tone="muted">最近搜索</Text><button type="button" className="searchClearRecent" onClick={clearRecent}>清空</button></div>
        <div>{recent.map((term) => <button key={term} type="button" onClick={() => setQuery(term)}>{term}</button>)}</div>
      </section>}
      {suggestions.length > 0 && <section className="searchSuggest">
        <Text size="label" tone="muted">热门搜索</Text>
        <div>{suggestions.map((term) => <button key={term} type="button" onClick={() => { setQuery(term); remember(term) }}>{term}</button>)}</div>
      </section>}
    </div>}

    {!empty && needle && shows('local') && (matches.local.length > 0 || scope === 'local') && <SearchSection title="本机游戏" count={matches.local.length} note="已经在这台设备上，点开即玩。">
      {matches.local.length
        ? <ResultGrid games={matches.local} onPlay={play} limit={scope === 'all' ? 9 : SHOWN} onMore={scope === 'all' ? () => setScope('local') : undefined} />
        : <p className="searchNote">本机没有匹配的游戏{scope === 'local' ? '，可以到「在线」或「商城」里找。' : '。'}</p>}
    </SearchSection>}

    {!empty && needle && shows('online') && (matches.online.length > 0 || scope === 'online') && <SearchSection title="在线目录" count={matches.online.length} note="来自各平台目录，点开即玩。">
      {matches.online.length
        ? <ResultGrid games={matches.online} onPlay={play} limit={scope === 'all' ? 9 : SHOWN} onMore={scope === 'all' ? () => setScope('online') : undefined} />
        : <p className="searchNote">在线目录没有匹配的游戏。</p>}
    </SearchSection>}

    {!empty && needle && shows('store') && (storePending || offline || stores.groups.length > 0 || scope === 'store') && <SearchSection title="商城" count={storeLabel} note="在商城里查看全部结果并加入本机。">
      {offline
        ? <p className="searchNote">当前离线，只能搜索本机与在线目录。</p>
        : storePending
          ? <p className="searchNote" role="status">正在搜索商城…</p>
          : <>
            {stores.groups.length > 0 && <div className="searchStoreGrid">
              {stores.groups.map((group) => group.failed
                ? <div key={group.id} className="searchStoreRow isFailed">
                  <span className="searchStoreText"><b>{group.label}</b><small>搜索失败，稍后再试。</small></span>
                  <button type="button" className="searchStoreGo" onClick={stores.retry}>重试</button>
                </div>
                : <button key={group.id} type="button" className={`searchStoreRow${group.games.length ? '' : ' isEmpty'}`} onClick={() => openStore(group.id)}>
                  <span className="searchStoreText">
                    <b>{group.label}<span>{storeRowCount(group)}</span></b>
                    <small>{group.games.length ? [...new Set(group.games.map((game) => game.name))].slice(0, 3).join('、') : '没有匹配的游戏'}</small>
                  </span>
                  <span className="searchStoreGo">去商城</span>
                </button>)}
            </div>}
            {storeKnown && storeCount === 0 && (
              <p className="searchNote">商城都没有「{needle}」，换个关键词再试。</p>
            )}
          </>}
    </SearchSection>}

    {empty && <section className="searchEmpty">
      <b>没有找到「{needle}」</b>
      <span>当前离线：只搜索了本机与在线目录。</span>
    </section>}
  </div>
}