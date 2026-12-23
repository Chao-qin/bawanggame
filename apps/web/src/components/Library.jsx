import { SYSTEMS } from '../platform-tabs.js'
import { Button } from 'antd-mobile'
import { CloseOutline, SearchOutline } from 'antd-mobile-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { copyText, copyTextDeferred } from '../clipboard.js'
import { fetchPopular, fetchRecent, recordPlay } from '../cloud.js'
import { FLASH_GAMES, bundledFlashWithoutCopies } from '../flash-games.js'
import { canCreateGameShortcut, createGameShortcut } from '../game-shortcut.js'
import { PAGE_SIZE } from '../list.js'
import { absolutePlayUrl, shareRoute, shareSource, shortcutRoute } from '../share-links.js'
import { copyShareLink, warmShortLink } from '../short-links.js'
import { gameKey, uninstallLocalGame, useLocalFlash, useLocalJars, useLocalRoms, useServerGames } from '../lobby-data.js'
import { backupFileName, exportGames, importGames, saveText } from '../local-backup.js'
import { before, TAB_NAMES } from '../names.js'
import { useNativeBack } from '../native-back.js'
import { explain } from '../readable.js'
import { useRefresher } from '../refresher.js'
import { FilePicker } from './FilePicker.jsx'
import { focusPage, Sheet } from './Sheet.jsx'
import { useConfirm } from './use-confirm.js'
import { GameArtwork, LibraryGameEntry, placeLabel } from './GameEntry.jsx'
import { ListHeading, ListView, StatusBanner, useInfiniteItems } from './ListView.jsx'
import { Text } from './Text.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'

const HISTORY_ROW_SIZE = 12
const SAVE_PLATFORM = { j2me: 'j2me', maopao: 'mrp', flash: 'flash', html5: 'html5', libretro: 'libretro' }
// The libraries games can be added to, from which files and from which store.
const INSTALL_FILES = { j2me: '.jar', flash: '.swf', libretro: '.nes / .gb / .gbc / .gba' }
const INSTALL_ACCEPT = { j2me: '.jar,.json,application/json', flash: '.swf,.json,application/x-shockwave-flash,application/json', libretro: '.nes,.gb,.gbc,.gba' }
const STORE_OF = { j2me: 'store', flash: 'flash-store' }
const BACKUPABLE = new Set(['j2me', 'flash'])
/** Where a page puts actions that stay below the list (App.jsx). */
export const SHELL_ACTIONS_ID = 'app-shell-actions'

function GameMenu({ game, onStart, onSelect, onRemove, onShare, onShortcut, onDetail, shareable, shortcut, onClose }) {
  return <Sheet open={Boolean(game)} label="游戏选项" className="gameMenu" onClose={onClose}>
    {game && <>
      <div className="optionHead">
        <GameArtwork src={game.iconUrl} name={game.name} className="optionIcon" />
        <div className="optionTitle"><strong>{game.name}</strong><span>{[game.vendor, placeLabel(game)].filter(Boolean).join(' · ')}</span></div>
        <Button fill="none" className="iconButton" onClick={onClose} aria-label="关闭"><CloseOutline aria-hidden="true" /></Button>
      </div>
      <div className="optionBody">
        <Button className="optionButton" color="primary" onClick={() => { onStart(game); onClose() }}>启动</Button>
        <Button className="optionButton" onClick={() => { onDetail(game); onClose() }}>详情</Button>
        {shareable && <Button className="optionButton" onClick={() => { onShare(game); onClose() }}>复制链接</Button>}
        {shortcut && <Button className="optionButton" onClick={() => { onShortcut(game); onClose() }}>添加到桌面</Button>}
        {game.local && <Button className="optionButton" onClick={() => { onSelect(game); onClose() }}>选择</Button>}
        {game.local && <Button className="optionButton optionDanger" color="danger" fill="outline" onClick={() => { onRemove(game); onClose() }}>卸载</Button>}
      </div>
    </>}
  </Sheet>
}

/** One game type's library. `active`: its tab is the one on screen (a tab that was opened stays mounted). `localVersion`
 *  changes when any page installs or removes a game, which this page reports with `onLocalChange`. */
export function Library({ kind: platform, storefront = false, active, localVersion, onLocalChange, onPlay, onOpenStore, onOpenSearch, refresher }) {
  const consoleFilter = SYSTEMS[platform] ? platform : 'all'
  const kind = consoleFilter === 'all' ? platform : 'libretro'
  const localFlash = useLocalFlash(kind === 'flash', localVersion)
  const local = useLocalJars(kind === 'j2me', localVersion)
  const localRoms = useLocalRoms(kind === 'libretro', localVersion)
  const serverKind = kind === 'j2me' || kind === 'maopao' || kind === 'html5' || kind === 'libretro' ? kind : null
  const server = useServerGames(serverKind)

  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState([])
  const [popular, setPopular] = useState([])
  const [menuGame, setMenuGame] = useState(null)
  const [selectMode, setSelectMode] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [removing, setRemoving] = useState(false)
  const [notice, setNotice] = useState(null)
  const [saveCount, setSaveCount] = useState(null)
  const confirm = useConfirm(active)
  const loading = local.loading || localFlash.loading || localRoms.loading || server.loading
  const savePlatform = SAVE_PLATFORM[kind]
  useEffect(() => {
    let alive = true
    if (!savePlatform) { setSaveCount(null); return undefined }
    createSaveLibraryCatalog().list({ platform: savePlatform }).then((list) => { if (alive) setSaveCount(list.length) }).catch(() => { if (alive) setSaveCount(null) })
    return () => { alive = false }
  }, [savePlatform, localVersion])
  // First paint waits for this tab's local and server records before showing the library in one go.
  const [firstReady, setFirstReady] = useState(() => !loading)
  useEffect(() => {
    if (firstReady || loading) return
    setFirstReady(true)
  }, [firstReady, loading])
  const failed = [local, localFlash, localRoms, server].filter((source) => source.error)
  const settled = useRef(false)
  const shareRun = useRef(0)
  if (!loading) settled.current = true
  const javaGames = useMemo(() => {
    if (kind !== 'j2me') return []
    const groups = new Map()
    for (const game of [...local.games, ...(kind === 'libretro' ? localRoms.games : []), ...server.games]) {
      const identity = window.LocalJars?.identity?.(game) || gameKey(game)
      const group = groups.get(identity)
      if (!group) groups.set(identity, { ...game, identity, localFiles: game.local ? [game.file] : [] })
      else if (game.local) group.localFiles.push(game.file)
    }
    return [...groups.values()]
  }, [kind, local.games, server.games])
  const installable = Boolean(INSTALL_FILES[kind])
  const backupable = BACKUPABLE.has(kind)
  const storeTab = kind === 'libretro' ? platform : STORE_OF[kind]
  const storeName = kind === 'libretro' ? `${SYSTEMS[platform]} 商城` : TAB_NAMES[storeTab]
  const localGames = kind === 'flash' ? localFlash.games : kind === 'libretro' ? localRoms.games : javaGames.filter((game) => game.local)
  const historySources = useMemo(() => {
    const entries = new Map()
    for (const game of [...local.games, ...(kind === 'libretro' ? localRoms.games : []), ...server.games]) {
      const key = `${game.kind}:${game.local ? 'local' : 'server'}:${game.file}`
      if ((consoleFilter === 'all' || game.system === consoleFilter) && !entries.has(key)) entries.set(key, game)
    }
    return entries
  }, [local.games, localRoms.games, server.games, consoleFilter, kind])
  // Play history only records what was opened; the game itself comes from this tab's library, which says where it
  // lives (a browser-installed JAR is not on the server). Records of other tabs and of games no longer in the library
  // (uninstalled, or older records the library cannot place) are left out instead of opening a game that fails to load.
  // The rows are limited after this filtering, so other tabs' records do not crowd this tab's games out.
  const historyGames = (items) => {
    if (!settled.current) return []
    const seen = new Set()
    return items.flatMap((item) => {
      if (item.kind !== kind) return []
      const where = item.local === true ? ['local'] : item.local === false ? ['server'] : ['local', 'server']
      const game = where.map((place) => historySources.get(`${item.kind}:${place}:${item.file}`)).find(Boolean)
      // The same identity the library groups by: a JAR installed in the browser and on the server is one game. Only
      // the Java library groups that way (MRP hall games can share a name and vendor and still be different files).
      const key = game && ((kind === 'j2me' && window.LocalJars?.identity?.(game)) || gameKey(game))
      if (!game || seen.has(key)) return []
      seen.add(key)
      return [{ ...item, ...game }]
    }).slice(0, HISTORY_ROW_SIZE)
  }
  const selectedGames = localGames.filter((game) => picked.has(gameKey(game)))

  function refreshHistory() {
    if (kind === 'flash') return
    fetchRecent(Infinity).then(setRecent)
    fetchPopular(Infinity).then(setPopular)
  }
  useEffect(refreshHistory, [kind])
  async function refresh() {
    refreshHistory()
    const sources = [local, localFlash, ...(kind === 'libretro' ? [localRoms] : []), ...(serverKind ? [server] : [])]
    const results = await Promise.all(sources.map((source) => source.refresh()))
    return results.every(Boolean)
  }
  useRefresher(refresher, platform, refresh)
  // A tab that is not on screen has nothing open over it.
  useEffect(() => {
    if (active) return
    setMenuGame(null)
    if (!removing) exitSelection()
  }, [active, removing])

  async function backupLocalGames() {
    if (busy || !localGames.length) return
    setBusy(true)
    setNotice(null)
    try {
      const text = await exportGames(kind)
      await saveText(text, backupFileName(kind))
      setNotice({ text: `已备份 ${localGames.length} 款本机游戏；用「添加」导入同一个文件即可恢复` })
    } catch (error) {
      setNotice({ text: `备份失败：${explain(error, '无法保存备份文件', 'backup')}`, failed: true })
    } finally {
      setBusy(false)
    }
  }

  function handlePlay(g) {
    onPlay(g)
    if (g.kind !== 'flash') {
      recordPlay(g)
      refreshHistory()
    }
  }

  function exitSelection() {
    setSelectMode(false)
    setPicked(new Set())
    // The bar that had the focus is gone.
    setTimeout(() => { if (active && document.activeElement === document.body) focusPage() })
  }

  // The back key ends the selection instead of leaving the app; an uninstall in progress ends first.
  useNativeBack(active && selectMode, () => { if (!removing) exitSelection() }, { escape: true })
  function openGame(game) {
    if (removing) return
    if (!selectMode) {
      if (game.kind === 'j2me') {
        const original = (game.local ? local.games : FLASH_GAMES).find((entry) => entry.file === game.file)
        const identity = original && window.LocalJars?.identity?.(original)
        game = javaGames.find((entry) => entry.identity === identity) || game
      }
      // Prepare the short link while the menu is open. Copying is then one clipboard write inside the tap, which is
      // what iOS and WebViews require; asking after the tap only lets them keep the long link.
      const share = shareRoute(game, platform)
      if (share) void warmShortLink(share)
      setMenuGame(game)
      return
    }
    if (!game.local) return
    const key = gameKey(game)
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function selectGame(game) {
    setPicked(new Set([gameKey(game)]))
    setNotice(null)
    setSelectMode(true)
  }

  async function removeGames(targets, confirmation) {
    if (busy || removing || targets.length === 0 || !(await confirm(confirmation, '卸载'))) return
    setRemoving(true)
    setNotice(null)
    let failed = 0
    for (const game of targets) {
      try {
        await uninstallLocalGame(game)
      } catch (error) {
        explain(error, '', 'uninstall')
        failed += 1
      }
    }
    onLocalChange()
    const removed = targets.length - failed
    setNotice({ text: `已卸载 ${removed} 款` + (failed ? `，${failed} 款卸载失败` : ''), failed })
    exitSelection()
    setRemoving(false)
  }

  async function shareGame(game) {
    // A second share must win over a slower answer for the first one; otherwise the clipboard and notice can end up
    // describing the game the player shared before.
    const run = ++shareRun.current
    const route = shareRoute(game, platform)
    if (!route) {
      setNotice({ text: '这款游戏没有在线来源，无法生成可恢复的链接。', failed: true })
      return
    }
    setNotice({ text: `正在为「${game.name}」生成短链接…` })
    try {
      const result = await copyShareLink(route, {
        longUrl: absolutePlayUrl(route),
        copy: copyText,
        copyDeferred: copyTextDeferred,
        current: () => run === shareRun.current,
      })
      if (result.stale) return
      setNotice({ text: result.short
        ? `已复制「${game.name}」的短链接，发给朋友即可直接开玩。`
        : `已复制「${game.name}」的游戏链接，发给朋友即可直接开玩。` })
    } catch (error) {
      if (run === shareRun.current) setNotice({ text: explain(error, '复制失败，请手动复制地址栏里的链接', 'share'), failed: true })
    }
  }

  async function pinGame(game) {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      const result = await createGameShortcut(game, shortcutRoute(game, platform))
      setNotice({ text: result?.pinned === false
        ? '已加入应用长按菜单的快捷方式（当前桌面不支持直接放置图标）。'
        : result?.pinned === true
          ? '已请求添加桌面图标，请在系统提示里确认。'
          : '已添加桌面图标，点图标可直接进入游戏。' })
    } catch (error) {
      setNotice({ text: `添加桌面图标失败：${explain(error, '系统不支持或操作被取消', 'shortcut')}`, failed: true })
    } finally {
      setBusy(false)
    }
  }

  const all = useMemo(
    () => (kind === 'flash' ? bundledFlashWithoutCopies(localFlash.games).concat(localFlash.games)
      : kind === 'j2me' ? javaGames
        : kind === 'libretro' ? [...localRoms.games, ...server.games]
          : serverKind ? server.games : []),
    [kind, javaGames, localFlash.games, localRoms.games, server.games, serverKind],
  )
  const games = useMemo(() => {
    return kind === 'libretro' && consoleFilter !== 'all' ? all.filter((game) => game.system === consoleFilter) : all
  }, [all, kind, consoleFilter])
  const listKey = `${kind}|${consoleFilter}`
  const paging = useInfiniteItems(games, listKey, consoleFilter !== 'all' ? '' : `library:${kind}`)

  function handleUpload(e) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    // A backup is one JSON file; game files are added as before. They are never mixed in one pick.
    const backups = files.filter((file) => /\.json$/i.test(file.name))
    if (backups.length) {
      if (files.length > 1) {
        setNotice({ text: '备份文件请单独导入', failed: true })
        return
      }
      if (!backupable) {
        setNotice({ text: '这个分类没有本机游戏备份', failed: true })
        return
      }
      setBusy(true)
      setNotice(null)
      backups[0].text()
        .then((text) => importGames(kind, text))
        .then(({ added, duplicates, failed: failures }) => {
          setNotice({
            text: [`已恢复 ${added} 款`, duplicates && `${duplicates} 款已安装过`, failures.length && `${failures.length} 款失败（${failures.slice(0, 2).join('；')}）`].filter(Boolean).join('，'),
            failed: failures.length > 0,
          })
          if (added) onLocalChange()
        })
        .catch((error) => setNotice({ text: `恢复失败：${explain(error, '不是有效的游戏备份', 'restore')}`, failed: true }))
        .finally(() => setBusy(false))
      return
    }
    setBusy(true)
    setNotice(null)
    const source = kind === 'flash' ? localFlash : kind === 'libretro' ? localRoms : local
    source.addFiles(files)
      .then(({ added, duplicates, failed }) => {
        setNotice({
          text: [`已导入 ${added} 款`, duplicates && `${duplicates} 款已安装过`, failed.length && `${failed.length} 个失败（${failed.slice(0, 3).join('；')}）`].filter(Boolean).join('，'),
          failed: failed.length,
        })
        if (added) onLocalChange()
      })
      .catch((error) => setNotice({ text: `导入失败：${explain(error, '本机存储不可用', 'import')}`, failed: true }))
      .finally(() => setBusy(false))
  }

  return (
    <section className="library">
      <nav className="libraryQuickLinks" aria-label="更多">
        <a href="#/settings">设置</a>
        <a href="#/me">我的</a>
        <a href="#/notices">公告</a>
        <a href="#/downloads">下载</a>
        <a href="#/netplay">联机</a>
        <a href="#/flash-room">Flash 共享</a>
      </nav>
      <div className="libraryToolbar">
        <button type="button" className="librarySearchEntry" onClick={onOpenSearch}><SearchOutline aria-hidden="true" />搜索游戏</button>
        <div className="libraryToolbarMeta">
          <Text size="meta" tone="muted" className="libraryCounts" role="status">
            {firstReady ? `${games.length} 款` : '正在读取游戏…'}
            {consoleFilter === 'all' && saveCount > 0 ? ` · ${saveCount} 个存档` : ''}
          </Text>
          {installable && <div className="libraryToolbarActions">
          {backupable && <Button size="small" fill="outline" disabled={busy || !localGames.length} onClick={backupLocalGames}>备份</Button>}
          <FilePicker fill="outline" accept={INSTALL_ACCEPT[kind]} multiple data-library={kind} onChange={handleUpload} disabled={busy || selectMode || removing}>
            {busy ? '导入中' : '添加'}
          </FilePicker>
          <Button size="small" fill="outline" disabled={busy || removing || (!selectMode && !localGames.length)} onClick={() => {
            if (selectMode) exitSelection()
            else setSelectMode(true)
          }}>{selectMode ? '取消' : '卸载'}</Button>
          </div>}
        </div>
      </div>
      {storefront && kind === 'libretro' && <nav className="consoleCatalogueSources" aria-label="卡带来源">
        {['gb', 'gbc'].includes(platform) && <a className="consoleCatalogueSource" href="https://hh.gbdev.io/" target="_blank" rel="noopener noreferrer">Homebrew Hub</a>}
        {platform === 'gba' && <a className="consoleCatalogueSource" href="https://github.com/gbadev-org/games" target="_blank" rel="noopener noreferrer">GBA Dev 目录</a>}
        <a className="consoleCatalogueSource" href="/libretro-games/CREDITS.md" target="_blank" rel="noopener noreferrer">卡带来源与许可</a>
      </nav>}
      {notice && <StatusBanner tone={notice.failed ? 'error' : 'success'}>{notice.text}</StatusBanner>}
      <ListView grid="gameGrid libraryCompactGrid" loading={!firstReady} error={failed.map((source) => source.error).join('；')} onRetry={() => failed.forEach((source) => source.refresh())}
        items={firstReady ? paging.items : []} total={firstReady ? paging.total : 0} resetKey={listKey}
        hasMore={firstReady && paging.hasMore} loadingMore={firstReady && paging.loadingMore} onLoadMore={paging.loadMore}
        endText={games.length > PAGE_SIZE ? `已显示全部 ${games.length} 款` : ''}
        empty={installable
            ? { title: '还没有游戏', hint: `点「添加」导入 ${INSTALL_FILES[kind]} 文件${backupable ? `或之前的备份（.json）` : ''}，${before('或到', storeName)}下载。`, action: onOpenStore ? { label: before('去', storeName), onClick: () => onOpenStore(storeTab) } : undefined }
            : serverKind
              ? { title: '目录暂时没有游戏', hint: '在线目录可能暂时为空，刷新后会重新读取。', action: { label: '刷新目录', onClick: refresh } }
              : { title: '还没有游戏', hint: '稍后刷新再看看。', action: { label: '刷新', onClick: refresh } }}>
        {(g) => (
          <LibraryGameEntry
            key={gameKey(g)}
            game={g}
            onOpen={openGame}
            selecting={selectMode}
            selected={selectMode && picked.has(gameKey(g))}
            disabled={removing || (selectMode && !g.local)}
          />
        )}
      </ListView>
      {selectMode && active && createPortal(<div className="selectBar" aria-label="已选游戏操作">
        <span role="status">已选 {selectedGames.length} 个</span>
        <Button color="danger" size="small" disabled={busy || removing || !selectedGames.length}
          onClick={() => removeGames(selectedGames, `卸载所选 ${selectedGames.length} 款游戏？这会删除本机副本${kind === 'j2me' || kind === 'flash' ? '及其存档' : ''}。`)}>
          {removing ? '卸载中…' : '批量卸载'}
        </Button>
        <Button size="small" disabled={removing} onClick={exitSelection}>取消</Button>
      </div>, document.getElementById(SHELL_ACTIONS_ID))}
      <GameMenu
        game={menuGame}
        onStart={handlePlay}
        shareable={Boolean(shareSource(menuGame))}
        shortcut={canCreateGameShortcut()}
        onShare={shareGame}
        onDetail={(game) => {
          const params = new URLSearchParams({ name: game.name || game.file, tab: platform })
          if (game.vendor) params.set('vendor', game.vendor)
          if (game.desc) params.set('desc', game.desc)
          if (game.size) params.set('size', String(game.size))
          if (game.iconUrl) params.set('icon', game.iconUrl)
          if (game.local) params.set('local', '1')
          window.location.hash = `#/game/${encodeURIComponent(game.kind)}/${encodeURIComponent(game.file)}?${params}`
        }}
        onShortcut={pinGame}
        onSelect={selectGame}
        onRemove={(game) => removeGames([game], game.kind === 'j2me' ? `卸载「${game.name}」的全部本机副本及存档？` : game.kind === 'flash' ? `卸载「${game.name}」及其存档？` : game.kind === 'libretro' ? `卸载「${game.name}」？这会删除本机 ROM 及其存档。` : `卸载「${game.name}」？这会删除本机副本。`)}
        onClose={() => setMenuGame(null)}
      />
    </section>
  )
}
