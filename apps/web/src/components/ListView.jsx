import { Button, DotLoading, SearchBar } from 'antd-mobile'
import { ExclamationTriangleOutline, GlobalOutline, LeftOutline, RightOutline } from 'antd-mobile-icons'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BrandMark } from '../brand/Brand.jsx'
import { scrollBehavior } from '../motion.js'
import { useRemembered } from '../remembered.js'
import { clampPage, listStatus, PAGE_SIZE, pageCount, pageNumbers } from '../list.js'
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

/** The arrows at either end stay focusable: a disabled button drops the focus of whoever just pressed it. */
function Pagination({ page, pages, total, onChange }) {
  const button = (target, label, content, props) => <Button key={label} fill="none" aria-label={label} onClick={() => { if (target !== page && target >= 1 && target <= pages) onChange(target) }} {...props}>{content}</Button>
  page = Math.min(page, pages)
  return <nav className="pagination" aria-label="分页">
    <span className="paginationStatus" role="status">第 {page} / {pages} 页{total != null && ` · 共 ${total.toLocaleString()} 款`}</span>
    {pages > 1 && <div className="paginationPages">
      {button(page - 1, '上一页', <LeftOutline />, { 'aria-disabled': page <= 1 || undefined })}
      {pageNumbers(page, pages).map((value, index) => (value
        ? button(value, `第 ${value} 页`, value, {
          'aria-current': value === page ? 'page' : undefined,
        })
        : <span key={`gap${index}`} className="paginationGap" aria-hidden="true">…</span>))}
      {button(page + 1, '下一页', <RightOutline />, { 'aria-disabled': page >= pages || undefined })}
    </div>}
  </nav>
}

/** Client-side paging. A new `resetKey` (the search) starts at page 1; the page stays in range when the list shrinks.
 *  `name`: the list, whose page is remembered. */
export function usePaging(items, resetKey, name) {
  const [state, setState] = useRemembered(`${name}.page`, { resetKey, page: 1 })
  const pages = pageCount(items.length)
  const page = clampPage(state?.resetKey === resetKey ? Number(state.page) || 1 : 1, pages)
  return {
    items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    pager: { page, pages, total: items.length, resetKey, onChange: (value) => setState({ resetKey, page: value }) },
  }
}

/**
 * The list every game page uses. `items` is the current page and `total` the number of games loaded before searching;
 * `pager` also tells when the list was paged or searched, which brings its top back into view. Games already loaded stay
 * on screen when part of the list failed, with the error above them.
 */
export function ListView({ grid = 'gameGrid', loading, error, offline, onRetry, items, total = items.length, empty, pager, children }) {
  const root = useRef(null)
  // A cached list paints before the browser can paint a placeholder; a list that arrives within a few frames must not
  // flash a grid of grey cards first. Only a read that is actually slow gets the skeleton.
  const [showSkeleton, setShowSkeleton] = useState(false)
  useEffect(() => {
    if (!loading) { setShowSkeleton(false); return undefined }
    const timer = setTimeout(() => setShowSkeleton(true), 180)
    return () => clearTimeout(timer)
  }, [loading])
  const position = `${pager.resetKey}|${pager.page}`
  const shownPosition = useRef(position)
  useLayoutEffect(() => {
    if (shownPosition.current === position) return
    shownPosition.current = position
    const node = root.current
    const top = node.getBoundingClientRect().top - node.closest('.main').getBoundingClientRect().top
    // A list that resets (search, filter, another page) comes back with a motion, the way a native list does, instead
    // of snapping under the finger.
    if (top < parseFloat(getComputedStyle(node).scrollMarginTop)) {
      node.scrollIntoView({ block: 'start', behavior: scrollBehavior() })
    }
  }, [position])

  // A remembered page the list no longer has.
  useEffect(() => {
    if (!loading && !error && !items.length && pager.page > pager.pages) pager.onChange(pager.pages)
  }, [loading, error, items.length, pager.page, pager.pages])

  const status = listStatus({ offline, loading, error, shown: items.length, total })
  return <div ref={root} className="listView" aria-busy={loading || undefined}>
    {error && status !== 'error' && <StatusBanner tone="error" onRetry={onRetry}>{error}</StatusBanner>}
    {status === 'loading' && showSkeleton && <ListSkeleton grid={grid} />}
    {status === 'error' && <ListState kind="error" title="加载失败" hint={error} action={{ label: '重试', onClick: onRetry }} />}
    {status === 'offline' && <ListState kind="offline" title="当前环境无法访问在线商城" hint="请更新到最新安装包后重试。" />}
    {status === 'empty' && <ListState kind="empty" {...empty} />}
    {status === 'ready' && <div className={grid}>{items.map(children)}</div>}
    {(status === 'ready' || pager.page > 1) && <Pagination {...pager} />}
  </div>
}
