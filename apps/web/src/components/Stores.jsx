import { Button, Input, Popup, TextArea } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { fetchArtwork, validArtwork } from '../artwork.js'
import { duplicateMessage, hasLocalJars, localJarName, useLocalFlash, useOnlineCatalog } from '../lobby-data.js'
import { addFromUrl, fillArtwork } from '../localFlash.js'
import { TAB_NAMES } from '../names.js'
import { useNativeBack } from '../native-back.js'
import { onlineFetch, onlineMode, onlineSourceUrl } from '../online.js'
import { useRefresher } from '../refresher.js'
import { useRemembered } from '../remembered.js'
import { FilePicker } from './FilePicker.jsx'
import { StoreGameEntry } from './GameEntry.jsx'
import { ListHeading, ListView, SearchField, StatusBanner } from './ListView.jsx'

/** A store's search and page, remembered, and the part of its catalogue they ask for. */
function useStoreSearch(id, request) {
  const [appliedQuery, setAppliedQuery] = useRemembered(`${id}.query`, '')
  const [query, setQuery] = useState(appliedQuery)
  const [page, setPage] = useRemembered(`${id}.page`, 1)
  const catalog = useOnlineCatalog(request({ query: appliedQuery, page }))
  function search(value) {
    const next = value.trim()
    if (next === appliedQuery && catalog.error) catalog.refresh()
    setPage(1)
    setQuery(value)
    setAppliedQuery(next)
  }
  return { catalog, appliedQuery, query, setQuery, page, setPage, search }
}

/** The one page every store uses: heading, search row (`filters` beside it), what just happened, the games. */
function StorePage({ id, text, refresher, store, filters, filterKey = '', onClearFilters, actions, message, children }) {
  const { catalog, appliedQuery, query, setQuery, page, setPage, search } = store
  const { pages = 1, total = 0 } = catalog.data
  useRefresher(refresher, id, catalog.refresh)
  const count = catalog.offline ? '' : catalog.loading ? '加载中' : catalog.error && !catalog.games.length ? '加载失败'
    : total != null ? `共 ${total.toLocaleString()} 款` : `共 ${pages} 页`
  return <section className="storePage">
    <ListHeading title={TAB_NAMES[id]} text={text} count={count}>
      <div className="storeActions">
        {actions}
        {!catalog.offline && <Button size="small" fill="outline" onClick={catalog.refresh} disabled={catalog.loading}>刷新</Button>}
      </div>
    </ListHeading>
    {!catalog.offline && <form className="toolbar storeFilters" onSubmit={(event) => { event.preventDefault(); search(query) }}>
      <SearchField placeholder="搜索游戏" value={query} onChange={setQuery} onSearch={search} onClear={() => search('')} />
      <Button size="small" fill="outline" type="submit">搜索</Button>
      {filters}
    </form>}
    {message && <StatusBanner tone={message.failed ? 'error' : 'success'}>{message.text}</StatusBanner>}
    <ListView grid="storeGrid" loading={catalog.loading} error={catalog.error} offline={catalog.offline} onRetry={catalog.refresh}
      items={catalog.games} pager={{ page, pages, total, resetKey: `${appliedQuery}|${filterKey}`, onChange: setPage }}
      empty={appliedQuery || filterKey
        ? { title: appliedQuery ? `没有找到「${appliedQuery}」` : '没有匹配的游戏', hint: filters ? '换个关键词或分类再试。' : '换个关键词再试。', action: { label: filterKey ? '清除筛选' : '清除搜索', onClick: () => { search(''); onClearFilters?.() } } }
        : { title: '目录暂时没有游戏', hint: '稍后刷新再看看。', action: { label: '刷新', onClick: catalog.refresh } }}>
      {children}
    </ListView>
  </section>
}

const addLabel = (busy, added) => (busy ? '下载中…' : added ? '已加入' : '加入库')

/** 「直链添加」: a web game from an address the player has. */
function DirectLinkSheet({ visible, onClose, onAdded }) {
  const [fields, setFields] = useState({ name: '', url: '', description: '', artwork: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (name) => (value) => setFields((current) => ({ ...current, [name]: value }))
  useNativeBack(visible, onClose)
  async function submit(event) {
    event.preventDefault()
    const name = fields.name.trim()
    setError('')
    if (!name) return setError('请填写游戏名称')
    if (!fields.url.trim()) return setError('请填写文件地址')
    setBusy(true)
    try {
      await addFromUrl(fields.url, { name, description: fields.description, artwork: validArtwork(fields.artwork) ? fields.artwork : undefined })
      setFields({ name: '', url: '', description: '', artwork: null })
      onAdded(name)
    } catch (cause) {
      setError(cause.code === 'already_exists' ? duplicateMessage(name) : cause.message || String(cause))
    } finally {
      setBusy(false)
    }
  }
  return <Popup visible={visible} onClose={onClose} closeOnMaskClick className="sheetPopup" maskClassName="optionBackdrop" bodyClassName="optionSheet">
    <section role="dialog" aria-modal="true" aria-label="直链添加">
      <header className="sheetHead"><strong>直链添加</strong><Button size="small" fill="none" onClick={onClose}>关闭</Button></header>
      <p className="sheetNote">地址要指向 .swf 文件，并且对方网站允许跨域下载。手机里的文件在{TAB_NAMES.flash}页点「添加」导入。</p>
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      <form className="sheetFields" onSubmit={submit}>
        <label>游戏名称<Input className="field" placeholder="输入游戏名称" value={fields.name} onChange={set('name')} aria-required="true" /></label>
        <label>文件地址<Input className="field" type="url" placeholder="https://…" value={fields.url} onChange={set('url')} aria-required="true" /></label>
        <label>游戏说明<TextArea className="field" placeholder="选填" rows={2} value={fields.description} onChange={set('description')} /></label>
        <FilePicker accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={(event) => set('artwork')(event.target.files?.[0] || null)}>{fields.artwork ? fields.artwork.name : '选择封面（可选）'}</FilePicker>
        <Button color="primary" type="submit" disabled={busy}>{busy ? '下载中…' : '加入库'}</Button>
      </form>
    </section>
  </Popup>
}

export function FlashStore({ active, localVersion, onLocalChange, refresher }) {
  const store = useStoreSearch('flash-store', ({ query, page }) => `/__flash/catalog?${new URLSearchParams({ query, page: String(page) })}`)
  const local = useLocalFlash(true, localVersion)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const [linking, setLinking] = useState(false)
  const addedKeys = useMemo(() => new Set(local.games.map((game) => game.dedupeKey)), [local.games])
  const isAdded = (game) => addedKeys.has(`url:/__flash/download/${game.code}`) || local.games.some((item) => item.sourceUrl.includes(`/__flash/download/${game.code}`))
  useEffect(() => { if (!active) setLinking(false) }, [active])

  async function download(game) {
    setBusy(game.code)
    setMessage(null)
    try {
      const suffix = `/__flash/download/${encodeURIComponent(game.code)}`
      const downloadUrl = onlineSourceUrl(suffix)
      const installed = local.games.find((item) => item.dedupeKey === `url:${downloadUrl}`)
      if (installed) {
        if (!installed.iconUrl && game.coverUrl) {
          await fillArtwork(installed.file, await fetchArtwork(game.coverUrl))
          onLocalChange()
        }
        setMessage({ text: duplicateMessage(game.name) })
        return
      }
      const detailResponse = await onlineFetch(`/__flash/detail/${encodeURIComponent(game.code)}`)
      if (!detailResponse.ok) throw new Error(`详情获取失败（HTTP ${detailResponse.status}）`)
      const detail = (await detailResponse.json()).game || game
      // The app host saves the SWF locally first; the record keeps the stable address as its source.
      const fetchBlob = onlineMode() === 'host' ? async () => {
        const response = await onlineFetch(suffix)
        if (!response.ok) throw new Error(`游戏下载失败（HTTP ${response.status}）`)
        return response.blob()
      } : undefined
      await addFromUrl(downloadUrl, { name: detail.name, artwork: await fetchArtwork(detail.coverUrl || game.coverUrl) }, undefined, fetchBlob)
      setMessage({ text: `已加入「${detail.name}」，可以在${TAB_NAMES.flash}页启动。` })
      onLocalChange()
    } catch (cause) {
      if (cause.code === 'already_exists') setMessage({ text: duplicateMessage(game.name) })
      else setMessage({ text: `下载失败：${cause.message || cause}`, failed: true })
    } finally {
      setBusy('')
    }
  }

  return <>
    <StorePage id="flash-store" text="从在线目录挑选网页小游戏，加入本机库。" refresher={refresher} store={store}
      message={message || (local.error ? { text: local.error, failed: true } : null)}
      actions={<Button size="small" fill="outline" onClick={() => setLinking(true)}>直链添加</Button>}>
      {(game) => <StoreGameEntry key={game.code}
        cover={{ src: game.coverUrl, fallback: game.name }} title={game.name} metadata="网页小游戏"
        action={{ onClick: () => download(game), disabled: busy !== '' || local.loading, label: addLabel(busy === game.code, isAdded(game)) }} />}
    </StorePage>
    <DirectLinkSheet visible={linking && active} onClose={() => setLinking(false)} onAdded={(name) => {
      setLinking(false)
      setMessage({ text: `已加入「${name}」，可以在${TAB_NAMES.flash}页启动。` })
      onLocalChange()
    }} />
  </>
}

const CATEGORIES = [['1', '角色'], ['2', '动作'], ['3', '益智'], ['4', '策略'], ['5', '射击'], ['7', '冒险'], ['8', '赛车'], ['9', '棋牌'], ['10', '养成'], ['11', '经营'], ['12', '飞行'], ['13', '格斗'], ['14', '体育']]

export function JavaStore({ localVersion, onLocalChange, refresher }) {
  const [category, setCategory] = useRemembered('store.category', '')
  const store = useStoreSearch('store', ({ query, page }) => {
    const params = new URLSearchParams({ page: String(page) })
    if (query) params.set('query', query)
    if (category) params.set('category', category)
    return '/__52java/catalog?' + params
  })
  const [busy, setBusy] = useState('')
  const [installed, setInstalled] = useState([])
  const [message, setMessage] = useState(null)
  const chooseCategory = (value) => {
    store.setPage(1)
    setCategory(value)
  }

  useEffect(() => {
    if (!hasLocalJars()) return undefined
    let alive = true
    window.LocalJars.list().then((records) => {
      if (alive) setInstalled(records)
    }).catch(() => {})
    return () => { alive = false }
  }, [localVersion])

  function isInstalled(game, records = installed) {
    const id = String(game.id)
    const file = localJarName(game.name, id)
    return records.some((record) => record.sourceId === id || record.file === file)
  }

  async function download(game) {
    const id = String(game.id)
    setBusy(id)
    setMessage(null)
    try {
      if (!hasLocalJars()) throw new Error('浏览器本机存储不可用')
      const records = await window.LocalJars.list()
      setInstalled(records)
      if (isInstalled(game, records)) {
        if (game.iconUrl && records.some((record) => record.sourceId === id && !record.sourceArtwork)) {
          if (await window.LocalJars.fillArtwork(id, await fetchArtwork(game.iconUrl))) onLocalChange()
        }
        setMessage({ text: duplicateMessage(game.name) })
        return
      }
      const response = await onlineFetch('/__52java/download?id=' + encodeURIComponent(id))
      if (!response.ok) {
        let reason = '下载失败'
        try { reason = (await response.json()).error || reason } catch (_) {}
        throw new Error(reason)
      }
      const blob = await response.blob()
      if (!blob.size) throw new Error('下载内容为空')
      const file = new File([blob], localJarName(game.name, id), { type: 'application/java-archive' })
      const record = await window.LocalJars.add(file, { sourceId: id, icon: await fetchArtwork(game.iconUrl) })
      setInstalled([...records, record])
      setMessage({ text: `已加入「${game.name}」，可以在${TAB_NAMES.j2me}页启动。` })
      onLocalChange()
    } catch (error) {
      if (error.code === 'already_installed') setMessage({ text: duplicateMessage(game.name) })
      else setMessage({ text: `下载失败：${error.message || error}`, failed: true })
    } finally {
      setBusy('')
    }
  }

  return <StorePage id="store" text="从在线目录挑选经典手机游戏，加入本机库。" refresher={refresher} store={store} message={message}
    filterKey={category} onClearFilters={() => chooseCategory('')}
    filters={<select className="categorySelect" value={category} onChange={(event) => chooseCategory(event.target.value)} aria-label="游戏分类">
      <option value="">全部分类</option>
      {CATEGORIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>}>
    {(game) => <StoreGameEntry key={game.id}
      cover={{ src: game.iconUrl, fallback: game.name }} title={game.name} metadata={`${game.plays.toLocaleString()} 次下载`}
      action={{ onClick: () => download(game), disabled: busy !== '', label: addLabel(busy === String(game.id), isInstalled(game)) }} />}
  </StorePage>
}
