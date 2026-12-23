import { useMemo, useState } from 'react'
import { SYSTEMS } from '../platform-tabs.js'
import { duplicateMessage, useInfiniteCatalog, useLocalRoms } from '../lobby-data.js'
import { downloads } from '../downloads.js'
import { withIdleWatch, readBlob } from '../idle.js'
import { onlineFetch, onlineMode, onlineSourceUrl } from '../online.js'
import { explain } from '../readable.js'
import { useDownloads } from '../use-downloads.js'
import { addFromHomebrew, list as listLocalRoms } from '../localRoms.js'
import { StoreGameEntry } from './GameEntry.jsx'
import { StorePage, installStatus } from './Stores.jsx'
import { before } from '../names.js'

const HOST_DOWNLOAD_MS = 130_000
const DOWNLOAD_ERRORS = {
  invalid_platform: '平台无效', invalid_slug: '游戏编号无效', invalid_file: '游戏文件无效',
  file_not_found: '游戏文件已下架', file_too_large: 'ROM 文件太大', not_a_rom: '下载内容不是有效的 ROM',
  homebrew_catalog_unavailable: '商城目录暂时不可用', homebrew_download_unavailable: '下载服务暂时不可用',
  quota_exceeded: '本机存储空间不足', storage_unavailable: '本机存储不可用',
}

function downloadError(code, message) {
  const error = new Error(message || DOWNLOAD_ERRORS[code] || '下载失败，请检查网络后重试')
  error.code = code || 'download_failed'
  return error
}

function errorText(error) {
  const upstream = error?.upstream === undefined ? '' : String(error.upstream).split(/\s/)[0]
  if (DOWNLOAD_ERRORS[upstream]) return DOWNLOAD_ERRORS[upstream]
  if (DOWNLOAD_ERRORS[error?.code]) return DOWNLOAD_ERRORS[error.code]
  return explain(error, '请检查网络后重试', 'homebrew store')
}

/** The Homebrew Hub store channel for one classic console. Search is local to this tab because the channel can be
 *  queried upstream; the download button installs the ROM into this device and the library starts it locally. */
export function HomebrewStore({ platform, localVersion, onLocalChange, refresher, layout, onOpenSearch }) {
  const [query, setQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const base = useMemo(() => `/__homebrew/catalog?${new URLSearchParams({ platform, query: appliedQuery })}`, [platform, appliedQuery])
  const catalog = useInfiniteCatalog(base)
  const store = useMemo(() => ({
    catalog,
    appliedQuery,
    query,
    setQuery,
    search: (value) => {
      const next = value.trim()
      if (next === appliedQuery && catalog.error) catalog.refresh()
      setQuery(value)
      setAppliedQuery(next)
    },
  }), [catalog, appliedQuery, query])
  const local = useLocalRoms(true, localVersion)
  const [jobs] = useDownloads()
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const addedKeys = useMemo(() => new Set((local.games || []).map((game) => game.dedupeKey)), [local.games])
  const keyOf = (game) => `homebrew:${game.slug}:${game.file}`
  const isAdded = (game) => addedKeys.has(keyOf(game))

  const search = (value) => {
    const next = value.trim()
    if (next === appliedQuery && catalog.error) catalog.refresh()
    setQuery(value)
    setAppliedQuery(next)
  }

  async function download(game) {
    const key = keyOf(game)
    if (busy) return
    if (!game.file) {
      setMessage({ text: '这款游戏暂时没有可下载的 ROM。', failed: true })
      return
    }
    setBusy(key)
    setMessage(null)
    const installer = {
      type: 'libretro-homebrew', slug: game.slug, file: game.file, name: game.name,
      developer: game.developer || '', description: game.description || '', license: game.license || '',
      sourceUrl: game.sourceUrl || '', coverUrl: game.coverUrl || '',
    }
    const jobId = `store:homebrew:${game.slug}:${game.file}`
    const suffix = `/__homebrew/download?${new URLSearchParams({ slug: game.slug, file: game.file })}`
    const host = onlineMode() === 'host'
    try {
      const records = (await listLocalRoms()).records
      if (records.some((record) => record.dedupeKey === key)) {
        if (!host) await downloads().ack(jobId).catch(() => {})
        setMessage({ text: duplicateMessage(game.name) })
        return
      }
      const fetchBlob = host
        ? () => withIdleWatch(async (watch) => {
          const response = await onlineFetch(suffix, watch.signal)
          if (!response.ok) {
            const body = await response.json().catch(() => null)
            throw downloadError(body?.error, `ROM 下载失败（HTTP ${response.status}）`)
          }
          return readBlob(response, watch)
        }, HOST_DOWNLOAD_MS)
        : () => downloads().fetchBlob({
          id: jobId, url: onlineSourceUrl(suffix), label: game.name, kind: 'libretro', installer,
        })
      const blob = await fetchBlob()
      if (!blob?.size) throw new Error('下载内容为空')
      await addFromHomebrew(installer, blob)
      if (!host) await downloads().ack(jobId).catch(() => {})
      setMessage({ text: `已加入「${game.name}」，${before('可以在', SYSTEMS[game.system] || '卡带')}页启动。` })
      onLocalChange?.()
    } catch (cause) {
      if (cause?.code === 'cancelled') return
      if (cause?.code === 'already_exists') {
        if (!host) await downloads().ack(jobId).catch(() => {})
        setMessage({ text: duplicateMessage(game.name) })
      } else setMessage({ text: `下载失败：${errorText(cause)}`, failed: true })
    } finally {
      setBusy('')
    }
  }

  return <StorePage id={platform.toLowerCase()} refresher={refresher} store={store} installed={local} layout={layout}
    onOpenSearch={onOpenSearch} message={message}
    intro={<p className="storeIntroText">来源：<a href="https://hh.gbdev.io/" target="_blank" rel="noopener noreferrer">Homebrew Hub</a>。下载前请核对每款游戏的授权；ROM 仅保存在本机，不随项目分发。</p>}
    filters={<form className="homebrewSearchForm" onSubmit={(event) => { event.preventDefault(); search(query) }}>
      <input className="homebrewSearchInput" aria-label="搜索游戏" placeholder="搜索游戏" value={query} onChange={(event) => setQuery(event.target.value)} />
      <button type="submit" className="homebrewSearchSubmit">搜索</button>
    </form>}>
    {(game) => <StoreGameEntry key={game.id || game.slug}
      cover={{ src: game.coverUrl || undefined, fallback: game.name }}
      title={game.name}
      metadata={[SYSTEMS[game.system], game.developer || '未知作者', `授权 ${game.license || '未注明'}`].filter(Boolean).join(' · ')}
      action={{
        onClick: () => download(game),
        disabled: busy !== '' || local.loading || !game.file,
        ...installStatus(busy === keyOf(game), isAdded(game), jobs.find((job) => job.id === `store:homebrew:${game.slug}:${game.file}`)),
      }} />}
  </StorePage>
}
