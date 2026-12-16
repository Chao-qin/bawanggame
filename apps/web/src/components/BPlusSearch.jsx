import { useMemo, useState } from 'react'
import { SearchOutline } from 'antd-mobile-icons'
import { useNativeBack } from '../native-back.js'
import { searchGames, useStoreSearch } from '../global-search.js'
import { BPlusCover, useBPlusGames } from './BPlusHome.jsx'
import { Text } from './Text.js'
import '../bplus.css'

const RECENT_KEY = 'xiaochao.search.recent'
const RESUME_KEY = 'xiaochao.search.resume'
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

const clearResume = () => { try { globalThis.sessionStorage?.removeItem(RESUME_KEY) } catch {} }
/** What a store handoff left behind, once: only opening a store keeps the search, not every way of leaving. */
const takeResume = () => {
  try {
    const saved = JSON.parse(globalThis.sessionStorage?.getItem(RESUME_KEY) || 'null')
    clearResume()
    if (!saved || typeof saved.query !== 'string') return null
    return { query: saved.query, scope: SCOPES.some(([id]) => id === saved.scope) ? saved.scope : 'all' }
  } catch { return null }
}
const writeResume = (value) => { try { globalThis.sessionStorage?.setItem(RESUME_KEY, JSON.stringify(value)) } catch {} }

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
const storeRowCount = (group) => group.games.length === 0
  ? '0 款'
  : group.total != null
    ? `${group.total} 款`
    : group.pages > 1 ? `首页 ${group.games.length} 款 · 共 ${group.pages} 页` : `${group.games.length} 款`

/** B+ global search: one field over this device, the platform catalogues and both stores — each answer shown apart. */
export function BPlusSearch({ onPlay, onBack, onOpenStore }) {
  const games = useBPlusGames()
  const [start] = useState(takeResume)
  const [query, setQuery] = useState(start?.query || '')
  const [scope, setScope] = useState(start?.scope || 'all')
  const [recent, setRecent] = useState(readRecent)
  const matches = useMemo(() => searchGames(games, query), [games, query])
  const stores = useStoreSearch(query)
  const needle = query.trim()
  const close = () => {
    // Going into a store keeps the search; closing it ends the search.
    clearResume()
    onBack?.()
  }
  useNativeBack(true, close, { escape: true })
  const storePending = Boolean(needle) && !stores.offline && (stores.loading || stores.term !== needle)
  // While a new term is being searched the groups still belong to the previous one, so they are not counted.
  const activeGroups = storePending ? [] : stores.groups
  const storeFailed = activeGroups.some((group) => group.failed)
  const storeKnown = activeGroups.every((group) => !group.failed && (group.games.length === 0 || group.total != null))
  const storeCount = activeGroups.reduce((sum, group) => sum + (group.games.length === 0 ? 0 : group.total ?? group.games.length), 0)
  // A failed ask is not "0 results": it says nothing about how many there are.
  const storeLabel = storeFailed && storeCount === 0 ? '—' : `${storeCount}${storeKnown ? '' : '+'}`
  const counts = { all: matches.local.length + matches.online.length + storeCount, local: matches.local.length, online: matches.online.length, store: storeCount }
  const empty = Boolean(needle) && !matches.local.length && !matches.online.length && !storePending
    && (stores.offline || (storeCount === 0 && !storeFailed))
  const remember = (term) => {
    const value = term.trim()
    if (!value) return
    const next = [value, ...recent.filter((item) => item !== value)].slice(0, 6)
    setRecent(next)
    try { globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(next)) } catch {}
  }
  const play = (game) => { remember(query); onPlay?.(game) }
  const openStore = (id) => {
    // Coming back from a store should show this search again; closing the search ends it.
    writeResume({ query, scope })
    remember(query)
    onOpenStore?.(id, needle)
  }
  const shows = (id) => scope === 'all' || scope === id
  const scopeCount = (id) => id === 'store' ? storeLabel : id === 'all' && !storeKnown ? `${counts.all}+` : String(counts[id])
  return <div className="bplusSearchPage">
    <h1 className="uiVisuallyHidden">搜索</h1>
    <header className="bplusSearchBar">
      <button type="button" className="bplusSearchBack" onClick={close} aria-label="返回">‹</button>
      <label className="bplusSearchField"><SearchOutline aria-hidden="true" /><input autoFocus aria-label="搜索游戏名或厂商" value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          const only = [...matches.local, ...matches.online]
          if (only.length === 1) play(only[0])
          else remember(query)
        }}
        placeholder="搜索游戏名或厂商" />
        {query && <button type="button" className="bplusSearchClear" onClick={() => setQuery('')} aria-label="清空搜索">×</button>}
      </label>
      <button type="button" className="bplusSearchCancel" onClick={close}>取消</button>
    </header>

    <div className="searchScopes" role="group" aria-label="搜索范围">
      {SCOPES.map(([id, label]) => <button key={id} type="button" aria-pressed={scope === id}
        className={scope === id ? 'isActive' : ''} onClick={() => setScope(id)}>
        {label}{needle && counts[id] > 0 && <b aria-hidden="true">{scopeCount(id)}</b>}
      </button>)}
    </div>

    {!needle && <>
      <section className="searchIntro">
        <Text size="label" tone="muted">搜索范围</Text>
        <dl className="searchScopeList">
          <div><dt>本机</dt><dd>已经装在这台设备上，点开即玩。</dd></div>
          <div><dt>在线</dt><dd>各平台目录里的游戏，同样点开即玩。</dd></div>
          <div><dt>商城</dt><dd>Flash 商城和 Java 商城，找的是能加入本机的游戏。</dd></div>
        </dl>
      </section>
      {recent.length > 0 && <section className="searchRecent">
        <Text size="label" tone="muted">最近搜索</Text>
        <div>{recent.map((term) => <button key={term} type="button" onClick={() => setQuery(term)}>{term}</button>)}</div>
      </section>}
    </>}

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

    {!empty && needle && shows('store') && (storePending || stores.offline || stores.groups.length > 0 || scope === 'store') && <SearchSection title="商城" count={storeLabel} note="在商城里查看全部结果并加入本机。">
      {stores.offline
        ? <p className="searchNote">当前离线，只能搜索本机与在线目录。</p>
        : storePending
          ? <p className="searchNote" role="status">正在搜索两个商城…</p>
          : <>
            {stores.groups.map((group) => group.failed
              ? <div key={group.id} className="searchStoreRow isFailed">
                <span className="searchStoreText"><b>{group.label}</b><small>搜索失败，稍后再试。</small></span>
                <button type="button" className="searchStoreGo" onClick={stores.retry}>重试</button>
              </div>
              : <button key={group.id} type="button" className="searchStoreRow" onClick={() => openStore(group.id)}>
                <span className="searchStoreText">
                  <b>{group.label}<span>{storeRowCount(group)}</span></b>
                  <small>{group.games.length ? [...new Set(group.games.map((game) => game.name))].slice(0, 3).join('、') : '没有匹配的游戏'}</small>
                </span>
                <span className="searchStoreGo">去商城</span>
              </button>)}
            {!storeFailed && stores.groups.every((group) => !group.games.length) && (
              <p className="searchNote">两个商城都没有「{needle}」，换个关键词再试。</p>
            )}
          </>}
    </SearchSection>}

    {empty && <section className="searchEmpty">
      <b>没有找到「{needle}」</b>
      <span>{stores.offline ? '当前离线：只搜索了本机与在线目录。' : '本机、在线目录和两个商城都没有匹配的游戏。'}</span>
      {!stores.offline && <div className="searchEmptyActions">
        <button type="button" onClick={() => openStore('flash-store')}>在 Flash 商城搜索</button>
        <button type="button" onClick={() => openStore('store')}>在 Java 商城搜索</button>
      </div>}
    </section>}
  </div>
}