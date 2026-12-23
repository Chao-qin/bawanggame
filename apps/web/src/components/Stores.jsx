import { Button, Input, TextArea } from 'antd-mobile'
import { RedoOutline } from 'antd-mobile-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchArtwork, validArtwork } from '../artwork.js'
import { bundledFlashForStoreCode } from '../flash-games.js'
import { readBlob, withIdleWatch } from '../idle.js'
import { duplicateMessage, hasLocalJars, localJarName, useLocalFlash, useInfiniteCatalog } from '../lobby-data.js'
import { addFromUrl, fillArtwork, list as listLocalFlash } from '../localFlash.js'
import { flashStoreCode } from '../share-links.js'
import { STORE_SEARCH_EVENT, takeStoreSearch } from '../global-search.js'
import { installJar } from '../game-install.js'
import { downloads } from '../downloads.js'
import { percentOf } from '../DownloadTray.jsx'
import { useDownloads } from '../use-downloads.js'
import { before, shownText, TAB_NAMES } from '../names.js'
import { recordPlay } from '../cloud.js'
import { onlineFetch, onlineMode, onlineSourceUrl } from '../online.js'
import { explain } from '../readable.js'
import { useRefresher } from '../refresher.js'
import { hasTouchInput } from '../responsive.js'
import { NoticeToast } from './NoticeToast.jsx'
import { useRemembered } from '../remembered.js'
import { FilePicker } from './FilePicker.jsx'
import { StoreActionCard, StoreGameEntry } from './GameEntry.jsx'
import { ListView, StatusBanner } from './ListView.jsx'
import { PickerSelect } from './PickerSelect.jsx'
import { StoreMasonry } from './StoreMasonry.jsx'
import { Sheet } from './Sheet.jsx'

/** A store's search, remembered, and the part of its catalogue it asks for. `onAdopt`: the store was opened
 *  with a query from elsewhere (the search page), so its own filters must not narrow that search. */
export function useStoreSearch(id, request, onAdopt) {
  const [appliedQuery, setAppliedQuery] = useRemembered(`${id}.query`, '')
  const [query, setQuery] = useState(appliedQuery)
  const catalog = useInfiniteCatalog(request({ query: appliedQuery }))
  function search(value) {
    const next = value.trim()
    if (next === appliedQuery && catalog.error) catalog.refresh()
    setQuery(value)
    setAppliedQuery(next)
  }
  // The search page opens this store with its query: the request arrives while the tab is opening, or while it is already open.
  const latestSearch = useRef(search)
  latestSearch.current = search
  const latestAdopt = useRef(onAdopt)
  latestAdopt.current = onAdopt
  useEffect(() => {
    const adopt = (query) => {
      latestAdopt.current?.()
      latestSearch.current(query || '')
    }
    const take = (event) => {
      if (event.detail?.id !== id) return
      // The event and the waiting request are one ask: clear it so a later mount does not search again.
      takeStoreSearch(id)
      adopt(event.detail.query)
    }
    globalThis.window?.addEventListener(STORE_SEARCH_EVENT, take)
    const waiting = takeStoreSearch(id)
    if (waiting !== null) adopt(waiting)
    return () => globalThis.window?.removeEventListener(STORE_SEARCH_EVENT, take)
  }, [id])
  return { catalog, appliedQuery, query, setQuery, search }
}

/** The one page every store uses: heading, search row (`filters` beside it), what just happened, the games. `installed`:
 *  the games of this device it compares with ({ error, refresh }), read again along with the catalogue. */
export function StorePage({ id, refresher, store, installed, filters, filterKey = '', onClearFilters, actions, message, layout, leading, children }) {
  const { catalog, appliedQuery, search } = store
  const { pages, total } = catalog
  const refresh = async () => (await Promise.all([catalog.refresh(), installed.refresh()])).every(Boolean)
  useRefresher(refresher, id, refresh)
  const count = catalog.offline ? '' : catalog.loading && !catalog.games.length ? '加载中' : catalog.error && !catalog.games.length ? '加载失败'
    : total != null ? `共 ${total.toLocaleString()} 款` : `共 ${pages} 页`
  const showRefresh = !catalog.offline && !hasTouchInput()
  const hasHeadActions = Boolean(appliedQuery || filters || actions || showRefresh)
  return <section className={`storePage${layout === 'masonry' ? ' storePageDiscovery' : ''}`}>
    <header className={`storeHead${hasHeadActions ? '' : ' storeHeadQuiet'}`}>
      <span className="storeHeadCount" role="status">{count}</span>
      <div className="storeHeadSearch">
        {appliedQuery && <button type="button" className="storeQuery" onClick={() => search('')} aria-label={`清除搜索 ${appliedQuery}`}>{appliedQuery} ×</button>}
        {!catalog.offline && filters}
        {actions}
        {showRefresh && <button type="button" className="storeRefresh" aria-label="刷新" title="刷新" onClick={refresh}><RedoOutline /></button>}
      </div>
    </header>
    {installed.error && <StatusBanner tone="error" onRetry={installed.refresh}>{installed.error}</StatusBanner>}
    {message?.failed && <StatusBanner tone="error">{message.text}</StatusBanner>}
    <NoticeToast notice={message} />
    <ListView Grid={layout === 'masonry' ? StoreMasonry : undefined} grid={`storeGrid${layout === 'masonry' ? ' storeMasonry' : ''}`} loading={catalog.loading} error={catalog.error} offline={catalog.offline} onRetry={catalog.refresh}
      items={catalog.games} total={total ?? undefined} resetKey={`${appliedQuery}|${filterKey}`}
      hasMore={catalog.hasMore} loadingMore={catalog.loadingMore} moreError={catalog.moreError}
      leading={leading} onLoadMore={() => catalog.loadMore()} onRetryMore={() => catalog.loadMore(true)} endText={catalog.hasMore || pages > 1 ? '没有更多了' : ''}
      empty={appliedQuery || filterKey
        ? { title: appliedQuery ? `没有找到「${appliedQuery}」` : '没有匹配的游戏', hint: filters ? '换个关键词或分类再试。' : '换个关键词再试。', action: { label: filterKey ? '清除筛选' : '清除搜索', onClick: () => { search(''); onClearFilters?.() } } }
        : { title: '目录暂时没有游戏', hint: '稍后刷新再看看。', action: { label: '刷新', onClick: refresh } }}>
      {children}
    </ListView>
  </section>
}

// The app's host answers once the whole file is saved, within its own two minutes (online.js).
const HOST_DOWNLOAD_MS = 130_000

export function installStatus(downloading, added, job, bundled = false) {
  const label = bundled ? '已内置' : downloading ? (job?.total ? `下载中 ${percentOf(job)}%` : '下载中…') : added ? '已加入' : '加入库'
  return { label, downloading, ready: !downloading && (bundled || added) }
}

/** 「直链添加」: a web game from an address the player has. */
function DirectLinkSheet({ visible, onClose, onAdded, onFailed, onBuiltIn }) {
  const [fields, setFields] = useState({ name: '', url: '', description: '', artwork: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (name) => (value) => setFields((current) => ({ ...current, [name]: value }))
  // The sheet can be closed while it downloads: then the page says what came of it.
  const shown = useRef(visible)
  shown.current = visible
  // Waiting took the focus off the disabled fields.
  const form = useRef(null)
  useEffect(() => {
    if (!busy && shown.current && document.activeElement === document.body) form.current?.querySelector('input')?.focus()
  }, [busy])
  async function submit(event) {
    event.preventDefault()
    const name = fields.name.trim()
    setError('')
    if (!name) return setError('请填写游戏名称')
    if (!fields.url.trim()) return setError('请填写文件地址')
    // A store address for a game that already ships with the page must not create a second, local copy of it.
    const bundled = bundledFlashForStoreCode(flashStoreCode(fields.url.trim()))
    if (bundled) {
      setFields({ name: '', url: '', description: '', artwork: null })
      onBuiltIn(bundled.name)
      return
    }
    setBusy(true)
    const jobId = `store:swf:${fields.url.trim()}`
    try {
      await addFromUrl(fields.url, { name, description: fields.description, artwork: validArtwork(fields.artwork) ? fields.artwork : undefined },
        () => downloads().fetchBlob({
          id: jobId,
          url: fields.url.trim(),
          label: name,
          kind: 'flash',
          installer: {
            type: 'flash',
            name,
            sourceUrl: fields.url.trim(),
            description: fields.description,
            artwork: validArtwork(fields.artwork) ? fields.artwork : undefined,
          },
        }))
      await downloads().ack(jobId).catch(() => {})
      setFields({ name: '', url: '', description: '', artwork: null })
      onAdded(name)
    } catch (cause) {
      if (cause.code === 'cancelled') return
      if (cause.code === 'already_exists') await downloads().ack(jobId).catch(() => {})
      const text = cause.code === 'already_exists' ? duplicateMessage(name) : explain(cause, '添加失败，请检查地址和网络', 'direct link')
      if (shown.current) setError(text)
      else onFailed(`「${name}」${text}`)
    } finally {
      setBusy(false)
    }
  }
  return <Sheet open={visible} label="直链添加" onClose={onClose}>
      <header className="sheetHead"><strong>直链添加</strong><Button size="small" fill="none" onClick={onClose}>关闭</Button></header>
      <p className="sheetNote">地址要指向 .swf 文件，并且对方网站允许跨域下载。{before('手机里的文件在', TAB_NAMES.flash)}页点「添加」导入。</p>
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      <form ref={form} className="sheetFields" onSubmit={submit}><fieldset disabled={busy}>
        <label>游戏名称<Input className="field" placeholder="输入游戏名称" disabled={busy} value={fields.name} onChange={set('name')} aria-required="true" /></label>
        <label>文件地址<Input className="field" type="url" placeholder="https://…" disabled={busy} value={fields.url} onChange={set('url')} aria-required="true" /></label>
        <label>游戏说明<TextArea className="field" placeholder="选填" rows={2} disabled={busy} value={fields.description} onChange={set('description')} /></label>
        <FilePicker accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={(event) => set('artwork')(event.target.files?.[0] || null)}>{fields.artwork ? fields.artwork.name : '选择封面（可选）'}</FilePicker>
        <Button color="primary" type="submit" disabled={busy}>{busy ? '下载中…' : '加入库'}</Button>
      </fieldset></form>
  </Sheet>
}

export function FlashStore({ active, localVersion, onLocalChange, refresher, layout, onPlay }) {
  const store = useStoreSearch('flash-store', ({ query }) => '/__flash/catalog?' + new URLSearchParams({ query }))
  const local = useLocalFlash(true, localVersion)
  const [jobs] = useDownloads()
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const [linking, setLinking] = useState(false)
  const installedGame = (game) => local.games.find((item) => item.dedupeKey === `url:/__flash/download/${game.code}` || item.sourceUrl?.includes(`/__flash/download/${game.code}`))
  useEffect(() => { if (!active) setLinking(false) }, [active])

  async function download(game) {
    if (bundledFlashForStoreCode(game.code)) {
      setMessage({ text: `「${game.name}」已内置，无需下载。` })
      return
    }
    setBusy(game.code)
    setMessage(null)
    const jobId = `store:flash:${game.code}`
    try {
      const suffix = `/__flash/download/${encodeURIComponent(game.code)}`
      const downloadUrl = onlineSourceUrl(suffix)
      // As it is stored now: another page may have removed it.
      const installed = (await listLocalFlash()).records.find((item) => item.dedupeKey === `url:${downloadUrl}`)
      if (installed) {
        if (!installed.artwork && game.coverUrl) {
          await fillArtwork(installed.id, await fetchArtwork(game.coverUrl))
        }
        if (onlineMode() !== 'host') await downloads().ack(jobId).catch(() => {})
        onLocalChange()
        setMessage({ text: duplicateMessage(game.name) })
        return
      }
      const detail = await withIdleWatch(async ({ signal }) => {
        const response = await onlineFetch(`/__flash/detail/${encodeURIComponent(game.code)}`, signal)
        if (!response.ok) throw new Error(`详情获取失败（HTTP ${response.status}）`)
        return (await response.json()).game || game
      })
      // The page's queue stores progress and can resume; the app host keeps saving the SWF itself, because only the
      // native side reaches its store.
      const fetchBlob = onlineMode() === 'host' ? () => withIdleWatch(async (watch) => {
        const response = await onlineFetch(suffix, watch.signal)
        if (!response.ok) throw new Error(`游戏下载失败（HTTP ${response.status}）`)
        return readBlob(response, watch)
      }, HOST_DOWNLOAD_MS) : () => downloads().fetchBlob({
        id: jobId,
        url: downloadUrl,
        label: detail.name,
        kind: 'flash',
        installer: { type: 'flash', name: detail.name, sourceUrl: downloadUrl, coverUrl: detail.coverUrl || game.coverUrl },
      })
      await addFromUrl(downloadUrl, { name: detail.name, artwork: await fetchArtwork(detail.coverUrl || game.coverUrl) }, fetchBlob)
      if (onlineMode() !== 'host') await downloads().ack(jobId).catch(() => {})
      setMessage({ text: `已加入「${detail.name}」，${before('可以在', TAB_NAMES.flash)}页启动。` })
      onLocalChange()
    } catch (cause) {
      if (cause.code === 'cancelled') return
      if (cause.code === 'already_exists') {
        if (onlineMode() !== 'host') await downloads().ack(jobId).catch(() => {})
        setMessage({ text: duplicateMessage(game.name) })
      } else setMessage({ text: `下载失败：${explain(cause, '请检查网络后重试', 'web store')}`, failed: true })
    } finally {
      setBusy('')
    }
  }

  return <>
    <StorePage id="flash-store" refresher={refresher} store={store} layout={layout}
      message={message} installed={local}
      leading={!store.appliedQuery ? <StoreActionCard key="flash-direct-link" title="直链添加" metadata="粘贴 .swf 地址加入游戏库" onClick={() => setLinking(true)} /> : null}>
      {(game) => {
        const bundled = bundledFlashForStoreCode(game.code)
        const installed = installedGame(game)
        const runnable = installed || bundled
        const job = jobs.find((job) => job.id === `store:flash:${game.code}`)
        const action = runnable
          ? { label: '启动', play: true, ready: true, disabled: false, onClick: () => onPlay?.(runnable) }
          : { onClick: () => download(game), disabled: busy !== '' || local.loading,
            ...installStatus(busy === game.code, false, job) }
        return <StoreGameEntry key={game.code}
          cover={{ src: game.coverUrl || bundled?.iconUrl, fallback: game.name }}
          title={game.name} metadata="Flash 小游戏" size={game.size}
          action={action} />
      }}
    </StorePage>
    <DirectLinkSheet visible={linking && active} onClose={() => setLinking(false)} onFailed={(text) => setMessage({ text, failed: true })} onBuiltIn={(name) => {
      setLinking(false)
      setMessage({ text: `「${name}」已内置，无需添加，${before('直接去', TAB_NAMES.flash)}页启动。` })
    }} onAdded={(name) => {
      setLinking(false)
      setMessage({ text: `已加入「${name}」，${before('可以在', TAB_NAMES.flash)}页启动。` })
      onLocalChange()
    }} />
  </>
}

const CATEGORIES = [['1', '角色'], ['2', '动作'], ['3', '益智'], ['4', '策略'], ['5', '射击'], ['7', '冒险'], ['8', '赛车'], ['9', '棋牌'], ['10', '养成'], ['11', '经营'], ['12', '飞行'], ['13', '格斗'], ['14', '体育']]
const CATEGORY_OPTIONS = [{ value: '', label: '全部分类' }, ...CATEGORIES.map(([value, label]) => ({ value, label }))]

// The server's answers (apps/server/src/java) a player can do something about.
const DOWNLOAD_ERRORS = { game_not_found: '游戏已下架', download_not_found: '游戏没有可用的下载', jar_too_large: '游戏文件太大', not_a_jar: '下载内容不是有效的游戏文件', invalid_game_id: '游戏编号无效' }

export function JavaStore({ localVersion, onLocalChange, refresher, layout, onPlay }) {
  const [jobs] = useDownloads()
  const [category, setCategory] = useRemembered('store.category', '')
  const store = useStoreSearch('store', ({ query }) => {
    const params = new URLSearchParams()
    if (query) params.set('query', query)
    if (category) params.set('category', category)
    return '/__52java/catalog' + (params.toString() ? '?' + params : '')
  }, () => setCategory(''))
  const [busy, setBusy] = useState('')
  const [installed, setInstalled] = useState([])
  const [installedError, setInstalledError] = useState('')
  const [message, setMessage] = useState(null)
  const chooseCategory = (value) => {
    setCategory(value)
  }

  async function readInstalled() {
    try {
      setInstalled(hasLocalJars() ? await window.LocalJars.list() : [])
      setInstalledError('')
      return true
    } catch (error) {
      setInstalledError(explain(error, '无法读取本机游戏，本机存储可能不可用或已被禁止', 'local games'))
      return false
    }
  }
  useEffect(() => { readInstalled() }, [localVersion])

  function installedRecord(game, records = installed) {
    const id = String(game.id)
    const file = localJarName(game.name, id)
    return records.find((record) => record.sourceId === id || record.file === file) || null
  }
  function isInstalled(game, records = installed) {
    return Boolean(installedRecord(game, records))
  }
  function localJavaGame(record, game) {
    return {
      kind: 'j2me', file: record.file || localJarName(game.name, String(game.id)), name: record.name || game.name,
      vendor: shownText(record.vendor), desc: '', size: record.data?.size || 0, local: true,
      sourceId: record.sourceId,
    }
  }

  async function download(game) {
    const id = String(game.id)
    const jobId = `store:j2me:${id}`
    setBusy(id)
    setMessage(null)
    try {
      if (!hasLocalJars()) throw new Error('本机存储不可用')
      const records = await window.LocalJars.list()
      setInstalled(records)
      if (isInstalled(game, records)) {
        if (game.iconUrl && records.some((record) => record.sourceId === id && !record.sourceArtwork)) {
          if (await window.LocalJars.fillArtwork(id, await fetchArtwork(game.iconUrl))) onLocalChange()
        }
        if (onlineMode() === 'server') await downloads().ack(jobId).catch(() => {})
        setMessage({ text: duplicateMessage(game.name) })
        return
      }
      const path = '/__52java/download?id=' + encodeURIComponent(id)
      const queued = onlineMode() === 'server'
      const installer = { type: 'j2me', id, name: game.name, iconUrl: game.iconUrl }
      const blob = queued
        ? await downloads().fetchBlob({ id: jobId, url: onlineSourceUrl(path), label: game.name, kind: 'j2me', installer })
        : await withIdleWatch(async (watch) => {
          const response = await onlineFetch(path, watch.signal)
          if (response.ok) return readBlob(response, watch)
          const code = await response.json().then((body) => body?.error, () => '')
          throw new Error(DOWNLOAD_ERRORS[code] || `服务器没有返回游戏（HTTP ${response.status}）`)
        }, HOST_DOWNLOAD_MS)
      if (!blob.size) throw new Error('下载内容为空')
      const record = await installJar({ id, name: game.name, iconUrl: game.iconUrl, blob })
      if (queued) await downloads().ack(jobId).catch(() => {})
      setInstalled([...records, record])
      setMessage({ text: `已加入「${game.name}」，${before('可以在', TAB_NAMES.j2me)}页启动。` })
      onLocalChange()
    } catch (error) {
      if (error.code === 'cancelled') return
      if (error.code === 'already_installed' && onlineMode() === 'server') {
        await downloads().ack(jobId).catch(() => {})
      }
      const upstreamCode = error.upstream === undefined ? undefined : String(error.upstream).split(/\s/)[0]
      const upstreamMessage = DOWNLOAD_ERRORS[upstreamCode]
      if (error.code === 'already_installed') setMessage({ text: duplicateMessage(game.name) })
      else if (upstreamMessage) setMessage({ text: `下载失败：${upstreamMessage}`, failed: true })
      else if (error.status === 404) setMessage({ text: `下载失败：${DOWNLOAD_ERRORS.game_not_found}`, failed: true })
      else setMessage({ text: `下载失败：${explain(error, '请检查网络后重试', 'phone store')}`, failed: true })
    } finally {
      setBusy('')
    }
  }

  return <StorePage id="store" refresher={refresher} store={store} layout={layout} installed={{ error: installedError, refresh: readInstalled }} message={message}
    filterKey={category} onClearFilters={() => chooseCategory('')}
    filters={<PickerSelect className="categorySelect" value={category} options={CATEGORY_OPTIONS} onChange={chooseCategory}
      title="选择分类" aria-label="游戏分类" />}>
    {(game) => {
      const record = installedRecord(game)
      const installed = record ? localJavaGame(record, game) : null
      const action = installed
        ? { label: '启动', play: true, ready: true, disabled: false,
          onClick: () => { recordPlay(installed); onPlay?.(installed) } }
        : { onClick: () => download(game), disabled: busy !== '',
          ...installStatus(busy === String(game.id), false, jobs.find((job) => job.id === `store:j2me:${game.id}`)) }
      return <StoreGameEntry key={game.id}
        cover={{ src: game.iconUrl, lookup: '/__52java/screenshot?id=' + encodeURIComponent(game.id), fallback: game.name }} title={game.name} metadata={`${game.plays.toLocaleString()} 次下载`}
        action={action} />
    }}
  </StorePage>
}
