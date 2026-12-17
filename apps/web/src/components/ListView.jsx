import { Button, DotLoading, SearchBar } from 'antd-mobile'
import { ExclamationTriangleOutline, GlobalOutline } from 'antd-mobile-icons'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BrandMark } from '../brand/Brand.jsx'
import { scrollBehavior } from '../motion.js'
import { listStatus, PAGE_SIZE } from '../list.js'
import './list-view.css'

/** Title row of a list page: what it is, how many games it has and the page's own actions. The count belongs to the
 *  title, not to the actions: squeezing it between the title and the buttons made the row read as one crowded cluster. */
export function ListHeading({ title, text, count, children }) {
  return <div className="sectionHeading">
    <div className="listHeadingMain">
      <div className="listHeadingTitle"><h2>{title}</h2>{count && <span className="count" role="status">{count}</span>}</div>
      {text && <p className="listHeadingText">{text}</p>}
    </div>
    {children && <div className="listHeadingSide">{children}</div>}
  </div>
}

export function SearchField(props) {
  return <SearchBar className="search" {...props} />
}

/** One line above or instead of a list: what went wrong, what succeeded, what is still loading. */
export function StatusBanner({ tone, onRetry, children }) {
  return <div className={`listBanner listBanner-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <span>{tone === 'loading' && <DotLoading />} {children}</span>
    {onRetry && <Button size="small" fill="outline" onClick={onRetry}>重试</Button>}
  </div>
}

const STATE_ICONS = { error: ExclamationTriangleOutline, offline: GlobalOutline, empty: BrandMark }

function ListState({ kind, title, hint, action }) {
  const Icon = STATE_ICONS[kind]
  return <div className={`listState listState-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
    <span className="listStateIcon" aria-hidden="true"><Icon /></span>
    <strong>{title}</strong>
    {hint && <p>{hint}</p>}
    {action && <Button size="small" fill="outline" onClick={action.onClick}>{action.label}</Button>}
  </div>
}

function ListSkeleton({ grid }) {
  return <div className={grid} role="status" aria-label="正在加载">
    {/* The artwork slot reuses .gameArtwork so its responsive size matches the real card at every breakpoint. */}
    {Array.from({ length: 12 }, (_, index) => <div key={index} className="skeletonCard" aria-hidden="true"><i className="gameArtwork skeletonArtwork" /><span><i /><i /></span></div>)}
  </div>
}

/** The bottom of an infinite list: a sentinel that asks for the next chunk as it comes into view. A failed chunk stays
 *  below the games that did load and can be retried without losing them; the last chunk ends with a quiet line. */
function ListMore({ hasMore, loading, error, paused = false, onLoadMore, onRetry, endText = '没有更多了' }) {
  const sentinel = useRef(null)
  const latest = useRef(onLoadMore)
  latest.current = onLoadMore
  const supported = typeof IntersectionObserver !== 'undefined'
  useEffect(() => {
    if (!supported || !hasMore || loading || error || paused) return undefined
    const node = sentinel.current
    if (!node) return undefined
    let timer = 0
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      // A quick scroll can produce several callbacks; one request at a time is enough. The data hook also holds an
      // in-flight guard.
      clearTimeout(timer)
      timer = setTimeout(() => latest.current?.(), 120)
    }, { rootMargin: '0px 0px 320px 0px', threshold: 0.01 })
    observer.observe(node)
    return () => { clearTimeout(timer); observer.disconnect() }
  }, [supported, hasMore, loading, error, paused])

  if (loading) return <div className="listMore" role="status"><DotLoading /><span>正在加载…</span></div>
  if (error) return <div className="listMore listMore-error" role="alert"><span>{error}</span><Button size="small" fill="outline" onClick={onRetry}>重试</Button></div>
  if (!hasMore) return <div className="listMore listMore-end" role="status">{endText}</div>
  if (!supported) return <div className="listMore"><Button size="small" fill="outline" onClick={onLoadMore}>加载更多</Button></div>
  return <div ref={sentinel} className="listMoreSentinel" aria-hidden="true" />
}

// How many items of a list are on screen. It survives leaving the lobby (a game, 设置, 公告) so the list comes back
// with the same chunks instead of rebuilding from the first one; it is a quantity, not a page selector.
const REVEAL_MEMORY = 'xiaochao.listReveal.v1:'

function readReveal(key, size) {
  if (!key) return size
  try {
    const value = Number(globalThis.sessionStorage?.getItem(REVEAL_MEMORY + key))
    return Number.isFinite(value) && value >= size ? value : size
  } catch { return size }
}

function writeReveal(key, shown) {
  if (!key) return
  try { globalThis.sessionStorage?.setItem(REVEAL_MEMORY + key, String(shown)) } catch {}
}

/** Local lists reveal another PAGE_SIZE at a time. The first render after a new search starts at one chunk; the short
 *  pause makes the bottom loader readable and absorbs a burst of triggers from a fast flick. `memoryKey`: where the
 *  revealed count of this list is kept between visits; leave it empty for lists a search should always start over. */
export function useInfiniteItems(items, resetKey, memoryKey = '', size = PAGE_SIZE) {
  const [state, setState] = useState(() => ({ key: resetKey, shown: readReveal(memoryKey, size) }))
  const [loading, setLoading] = useState(false)
  const timer = useRef(0)
  const busy = useRef(false)
  const shown = state.key === resetKey ? state.shown : size

  useEffect(() => {
    if (state.key === resetKey) return
    clearTimeout(timer.current)
    busy.current = false
    setLoading(false)
    setState({ key: resetKey, shown: size })
  }, [resetKey, size, state.key])
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { writeReveal(memoryKey, shown) }, [memoryKey, shown])

  const hasMore = shown < items.length
  const loadMore = useCallback(() => {
    if (busy.current || shown >= items.length) return
    busy.current = true
    setLoading(true)
    timer.current = setTimeout(() => {
      setState((current) => {
        const base = current.key === resetKey ? current.shown : size
        return { key: resetKey, shown: Math.min(base + size, items.length) }
      })
      setLoading(false)
      busy.current = false
    }, 160)
  }, [items.length, resetKey, shown, size])

  return { items: items.slice(0, shown), total: items.length, hasMore, loadingMore: loading, loadMore }
}

/**
 * The list every game page uses. `items` is everything loaded so far; the sentinel below asks for the next chunk.
 * `resetKey` is the search/filter identity: changing it brings the top of the list back into view, while loading more
 * never moves the page under the finger. Games already loaded stay on screen when the next chunk fails.
 */
export function ListView({ grid = 'gameGrid', loading, error, offline, onRetry, items, total = items.length, empty, resetKey = '', hasMore = false, loadingMore = false, moreError = null, onLoadMore, onRetryMore, endText, children }) {
  const root = useRef(null)
  const shownReset = useRef(resetKey)
  // A search or filter resets the list; while the list travels back to its top the sentinel would still be on screen at
  // the old bottom and ask for the next chunk of the new list. Hold it until the scroll has settled.
  const [resetting, setResetting] = useState(false)
  const resetTimer = useRef(0)
  useLayoutEffect(() => {
    if (shownReset.current === resetKey) return undefined
    shownReset.current = resetKey
    setResetting(true)
    clearTimeout(resetTimer.current)
    resetTimer.current = setTimeout(() => setResetting(false), 400)
    const node = root.current
    const main = node?.closest('.main')
    if (!node || !main) return () => clearTimeout(resetTimer.current)
    const top = node.getBoundingClientRect().top - main.getBoundingClientRect().top
    // A new search or filter comes back with a motion, the way a native list does, instead of snapping under the finger.
    if (top < parseFloat(getComputedStyle(node).scrollMarginTop)) {
      node.scrollIntoView({ block: 'start', behavior: scrollBehavior() })
    }
    return () => clearTimeout(resetTimer.current)
  }, [resetKey])
  useEffect(() => () => clearTimeout(resetTimer.current), [])

  const status = listStatus({ offline, loading, error, shown: items.length, total })
  return <div ref={root} className="listView" aria-busy={loading || loadingMore || undefined}>
    {error && status !== 'error' && <StatusBanner tone="error" onRetry={onRetry}>{error}</StatusBanner>}
    {status === 'loading' && <ListSkeleton grid={grid} />}
    {status === 'error' && <ListState kind="error" title="加载失败" hint={error} action={{ label: '重试', onClick: onRetry }} />}
    {status === 'offline' && <ListState kind="offline" title="当前环境无法访问在线商城" hint="请更新到最新安装包后重试。" />}
    {status === 'empty' && <ListState kind="empty" {...empty} />}
    {status === 'ready' && <div className={grid}>{items.map(children)}</div>}
    {status === 'ready' && <ListMore hasMore={hasMore} loading={loadingMore} error={moreError} paused={resetting} onLoadMore={onLoadMore} onRetry={onRetryMore} endText={endText} />}
  </div>
}
