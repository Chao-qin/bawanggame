import { SYSTEMS, revealTab, storeIndex } from './platform-tabs.js'
import { Button } from 'antd-mobile'
import { ArrowsAltOutline, LeftOutline, SearchOutline, SetOutline, ShrinkOutline } from 'antd-mobile-icons'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom'
import { prefetchServerGames } from './lobby-data.js'
import { ACCOUNT_CHANGE_EVENT, ACCOUNT_KEY, readAccount, refreshAccount } from './account.js'
import { LoginPage } from './components/LoginPage.jsx'
import { J2MEPlayer } from './runtime/J2MEPlayer.jsx'
import { MrpPlayer } from './runtime/MrpPlayer.jsx'
import { LocalRevivalPlayer } from './runtime/LocalRevivalPlayer.jsx'
import { FlashPlayer } from './runtime/FlashPlayer.jsx'
import { HTML5Player } from './runtime/HTML5Player.jsx'
import { LibretroPlayer } from './runtime/LibretroPlayer.jsx'
import { RuntimeFailure, RuntimeLoading } from './runtime/RuntimeStatus.jsx'
import { applyFrameStatus, clearFrameFailure } from './runtime/frame-status.js'
import { RuntimeSettingsSheet } from './runtime/RuntimeSettingsSheet.jsx'
import { RuntimeCapture, SchemeNotice } from './runtime/SchemePanel.jsx'
import { BubbleGameIcon, FlashGameIcon, Html5GameIcon, JavaGameIcon, LibretroGameIcon } from './components/PlatformIcons.jsx'
import { ScreenAdjuster, usePhoneScreenPlace, useScreenPlace } from './runtime/ScreenPlace.jsx'
import { schemeGame } from './keyboard/schemes.js'
import { DEFAULT_PLACE, KEYPAD_RESET_EVENT } from './runtime/keypad-prefs.js'
import { SchemeContext, useSchemeSession } from './runtime/scheme-session.js'
import { useKeypadPrefs, useRuntimeOrientation, useViewportOrientation } from './runtime/RuntimeKeypad.jsx'
import { BPlusDiscover, BPlusHome } from './components/BPlusHome.jsx'
import { CirclePage } from './components/CirclePage.jsx'
import { needsOnboarding, Welcome } from './components/Welcome.jsx'
import { BPlusSearch } from './components/BPlusSearch.jsx'
import { requestStoreSearch } from './global-search.js'
import { BPlusGameDetail } from './components/BPlusGameDetail.jsx'
import { StatsPage } from './components/StatsPage.jsx'
import { ProfileEditPage } from './components/ProfileEditPage.jsx'
import { AboutPage } from './components/AboutPage.jsx'
import { PrivacyPage } from './components/PrivacyPage.jsx'
import { FavoritesPage } from './components/FavoritesPage.jsx'
import { AchievementsPage } from './components/AchievementsPage.jsx'
import { AnnualPage } from './components/AnnualPage.jsx'
import { CollectionsPage } from './components/CollectionsPage.jsx'
import { TidePage } from './components/TidePage.jsx'
import { BPlusNav } from './components/BPlusNav.jsx'
import { RouteBoundary } from './components/RouteBoundary.jsx'
import { DirectPlayGate } from './components/DirectPlayGate.jsx'
import { DownloadTray } from './DownloadTray.jsx'
import { ensureDirectGame, messageOf } from './direct-play.js'
import { buildPlayRoute, sourceFromQuery } from './share-links.js'
import { NoticeCenter, UpdateNotices, useUpdateNotices } from './components/UpdateNotices.jsx'
import { DesktopSiteNotice } from './components/DesktopSiteNotice.jsx'
import { BrandMark, BrandWordmark } from './brand/Brand.jsx'
import { Library, SHELL_ACTIONS_ID } from './components/Library.jsx'
import { StatusBanner } from './components/ListView.jsx'
import { Disclaimer } from './components/Disclaimer.jsx'
import { useNativeBack } from './native-back.js'
import { readProfile, writeProfile } from './profile.js'
import { PlayerAvatar } from './components/PlayerAvatar.jsx'
import { installApp } from './install-app.js'
import { keepTab, question } from './components/Sheet.jsx'
import { RefreshablePane } from './components/RefreshablePane.jsx'
import { SubPage } from './components/SubPage.jsx'
import { TAB_NAMES } from './names.js'
import { cleanupRuntimeArtifacts } from './runtime/cleanup.js'
import { prefersReducedMotion, scrollBehavior } from './motion.js'
import { installResponsiveContract } from './responsive.js'
import { isEmbeddedHost } from './online.js'
import { requestOrientation } from './orientation.js'
import { RUNTIME_SHEET_EVENT } from './runtime/KeypadPiece.jsx'
import { GAME_REFRESH_REQUEST_EVENT, installGameUnloadGuard, isReloadShortcut, reloadPage } from './runtime/refresh-guard.js'
import { trackPlay } from './analytics.js'
import { startPlayClock } from './playtime.js'
import { readText, writeText } from './storage.js'

const KeyboardTestPage = lazy(() => import('./keyboard/KeyboardTestPage.jsx').then((module) => ({ default: module.KeyboardTestPage })))
const KeyboardSystemPage = lazy(() => import('./keyboard/KeyboardSystemPage.jsx').then((module) => ({ default: module.KeyboardSystemPage })))
const AdminPage = lazy(() => import('./admin/AdminPage.jsx').then((module) => ({ default: module.AdminPage })))
const SaveCenterPage = lazy(() => import('./components/SaveCenterPage.jsx').then((module) => ({ default: module.SaveCenterPage })))
const SettingsPage = lazy(() => import('./components/SettingsPage.jsx').then((module) => ({ default: module.SettingsPage })))
const ProfilePage = lazy(() => import('./components/ProfilePage.jsx').then((module) => ({ default: module.ProfilePage })))
const DevicePage = lazy(() => import('./components/DevicePage.jsx').then((module) => ({ default: module.DevicePage })))
const GameDetailPage = lazy(() => import('./components/GameDetailPage.jsx').then((module) => ({ default: module.GameDetailPage })))
const BackupPage = lazy(() => import('./components/BackupPage.jsx').then((module) => ({ default: module.BackupPage })))
const NoticesPage = lazy(() => import('./components/NoticesPage.jsx').then((module) => ({ default: module.NoticesPage })))
const DownloadsPage = lazy(() => import('./components/DownloadsPage.jsx').then((module) => ({ default: module.DownloadsPage })))
const NetplayPage = lazy(() => import('./components/NetplayPage.jsx').then((module) => ({ default: module.NetplayPage })))
const FlashNetplayPage = lazy(() => import('./components/FlashNetplayPage.jsx').then((module) => ({ default: module.FlashNetplayPage })))
const FrameRoomPage = lazy(() => import('./components/FrameRoomPage.jsx').then((module) => ({ default: module.FrameRoomPage })))

const TABS = [['j2me', JavaGameIcon], ['maopao', BubbleGameIcon], ['flash', FlashGameIcon], ['html5', Html5GameIcon], ...Object.keys(SYSTEMS).map(id => [id, LibretroGameIcon])]
  .map(([id, Icon]) => ({ id, label: SYSTEMS[id] || TAB_NAMES[id], Icon }))

const TAB_IDS = new Set(TABS.map((item) => item.id))
const STORE_TABS = new Set(['store', 'flash-store'])
const GAME_KINDS = new Set(['j2me', 'maopao', 'local-revival', 'flash', 'html5', 'libretro'])
const FRAME_RUNTIME_KINDS = new Set(['j2me', 'maopao'])
export const RUNTIME_EXIT_MESSAGE = 'xiaochao:runtime-exit'
const RUNTIME_READY_MESSAGE = 'xiaochao:runtime-ready'
// The runtime frame owns the exit confirmation. When the user keeps playing, the parent must release the
// navigation it blocked, or every later back gesture is swallowed by a blocker that never resets.
const RUNTIME_CANCEL_EXIT_MESSAGE = 'xiaochao:runtime-cancel-exit'
const FRAME_TIMEOUT_MS = 30_000
const noopCleanup = () => {}
const SEARCH_SHORTCUT = (() => {
  const platform = String(globalThis.navigator?.platform || globalThis.navigator?.userAgent || '')
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? '⌘K' : 'Ctrl K'
})()
const decodeRouteParam = (value) => {
  if (!value) return ''
  try { return decodeURIComponent(value) } catch { return value }
}

function routeForLibrary(tab) {
  return { type: 'library', tab: TAB_IDS.has(tab) ? tab : 'j2me' }
}

function routeForGame(game, tab) {
  return { type: 'play', tab: TAB_IDS.has(tab) ? tab : 'j2me', game }
}

function routePath(route) {
  if (route.type === 'home') return '/home'
  if (route.type === 'search') return '/search'
  if (route.type === 'discover') return route.store ? `/discover?store=${encodeURIComponent(route.store)}` : '/discover'
  if (route.type === 'keyboard-test') return '/test/keyboard'
  if (route.type === 'keyboard') return route.scheme ? '/keyboard/scheme/' + encodeURIComponent(route.scheme) : '/keyboard'
  if (route.type === 'admin') return '/admin'
  if (route.type === 'play') return buildPlayRoute(route.game, route.tab)
  return '/library/' + route.tab
}

function KeyboardIcon({ off = false }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
    {off && <path d="M4 4l16 16" />}
  </svg>
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null
}

function exitFullscreen() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen
  return typeof exit === 'function' ? Promise.resolve(exit.call(document)) : Promise.resolve()
}

function Player({ game, onBack, onCancelBack, nativeBackSignal }) {
  const [confirming, setConfirming] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [fullscreenProblem, setFullscreenProblem] = useState('')
  // A refresh throws the running emulator away: guard browser reload/close, and catch F5 / Ctrl+R / Cmd+R ourselves
  // so the confirmation speaks in the app's own words before the native prompt can appear.
  useEffect(() => installGameUnloadGuard(window), [])
  useEffect(() => {
    const askRefresh = () => {
      setConfirming(false)
      setRefreshing(true)
    }
    const onKeyDown = (event) => {
      if (!isReloadShortcut(event)) return
      event.preventDefault()
      event.stopPropagation?.()
      askRefresh()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener(GAME_REFRESH_REQUEST_EVENT, askRefresh)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener(GAME_REFRESH_REQUEST_EVENT, askRefresh)
    }
  }, [])
  const confirmRefresh = useCallback(() => {
    setRefreshing(false)
    reloadPage(window)
  }, [])
  // A save slot was read: a frame reloads its document (the slot is applied at start), the Flash player remounts.
  const [runtimeEpoch, setRuntimeEpoch] = useState(0)
  useEffect(() => {
    const reload = () => {
      if (isRuntimeFrame()) window.location.reload()
      else setRuntimeEpoch((value) => value + 1)
    }
    window.addEventListener('xiaochao:runtime-reload', reload)
    return () => window.removeEventListener('xiaochao:runtime-reload', reload)
  }, [])
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(fullscreenElement()))
  const runtimeOrientation = useRuntimeOrientation()
  const [runtimeReadyFor, setRuntimeReadyFor] = useState('')
  // The toolbar's room follows the screen itself (mobile-ui.css): a landscape or fullscreen one starts with it collapsed.
  const viewportOrientation = useViewportOrientation()
  const toolbarRoom = isFullscreen ? 'fullscreen' : viewportOrientation
  const [toolbarChoice, setToolbarChoice] = useState(null)
  const phoneRuntime = game.kind === 'j2me' || game.kind === 'maopao'
  const keypadFamily = phoneRuntime ? 'phone' : game.kind === 'flash' ? 'flash' : game.kind === 'libretro' ? 'libretro' : null
  // The one 设置 sheet: the open tab, or null while closed. It reopens on the tab last shown.
  const [sheetTab, setSheetTab] = useState(null)
  const [lastSheetTab, setLastSheetTab] = useState(keypadFamily ? 'mapping' : 'emulator')
  const openSheet = useCallback((tab) => {
    setSheetTab(tab)
    setLastSheetTab(tab)
  }, [])
  const closeSheet = useCallback(() => setSheetTab(null), [])
  const toggleSheet = () => (sheetTab ? closeSheet() : openSheet(lastSheetTab))
  // The 画面方案: the saved one, the one shown while a finger moves it in 「调整画面」, and whether that is open.
  const screen = useScreenPlace(keypadFamily || 'phone', schemeGame(game))
  const [screenDraft, setScreenDraft] = useState(null)
  const [adjustingScreen, setAdjustingScreen] = useState(false)
  const screenPlace = screenDraft || screen.place
  usePhoneScreenPlace(screenPlace, phoneRuntime)
  const adjustScreen = useCallback(() => {
    setSheetTab(null)
    setAdjustingScreen(true)
  }, [])
  const finishAdjusting = useCallback(() => {
    setScreenDraft(null)
    setAdjustingScreen(false)
  }, [])
  const hasSettings = Boolean(keypadFamily) || game.kind === 'j2me'
  // The toolbar shows or hides the keypad at any time; this is the current scheme's screen keyboard setting.
  const schemes = useSchemeSession(game, runtimeOrientation)
  const [keypadPrefs, updateKeypadPrefs] = useKeypadPrefs(keypadFamily || 'phone', schemes && { ...schemes, forcePinned: true })
  const toolbarCollapsed = toolbarChoice?.room === toolbarRoom ? toolbarChoice.collapsed : toolbarRoom !== 'portrait'
  const [toolbarDock, setToolbarDock] = useState({ side: 'left', y: 0.25 })
  const toolbarDrag = useRef(null)
  const suppressToolbarClick = useRef(false)
  const playerRef = useRef(null)
  const stageRef = useRef(null)
  const applyFullscreenRef = useRef(noopCleanup)
  const lastNativeBackSignal = useRef(nativeBackSignal)
  const runtimeCleanupRef = useRef(noopCleanup)
  const exitStartedRef = useRef(false)
  const exitOpener = useRef(null)
  const requestBack = useCallback(() => {
    if (exitStartedRef.current) return
    exitOpener.current = document.activeElement === document.body ? null : document.activeElement
    setConfirming(true)
  }, [])
  const settingsReady = game.kind === 'j2me' && runtimeReadyFor === game.file
  const onToolbarPointerDown = (event) => {
    if (!toolbarCollapsed || event.button !== 0) return
    toolbarDrag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, startY: toolbarDock.y, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onToolbarPointerMove = (event) => {
    const drag = toolbarDrag.current
    if (!drag || drag.id !== event.pointerId) return
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return
    drag.moved = true
    const box = playerRef.current?.getBoundingClientRect()
    if (!box || !box.width || !box.height) return
    const half = 22
    const y = Math.max(half, Math.min(box.height - half, drag.startY * box.height + event.clientY - drag.y)) / box.height
    setToolbarDock({ side: event.clientX - box.left < box.width / 2 ? 'left' : 'right', y })
  }
  const onToolbarPointerEnd = (event) => {
    const drag = toolbarDrag.current
    if (!drag || drag.id !== event.pointerId) return
    suppressToolbarClick.current = drag.moved
    toolbarDrag.current = null
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'))
      window.dispatchEvent(new CustomEvent('xiaochao:viewportchange'))
      window.ScreenSetup?.refit?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [toolbarCollapsed])
  const registerRuntimeCleanup = useCallback((cleanup) => {
    runtimeCleanupRef.current = typeof cleanup === 'function' ? cleanup : noopCleanup
  }, [])
  // An antd Popup portalled to document.body lives outside the fullscreen element, so the browser hides it in
  // fullscreen. The runtime's overlay root sits inside .player and therefore stays visible in fullscreen too.
  const popupContainer = useCallback(() => (
    playerRef.current?.querySelector('.runtime-overlay-root') || document.body
  ), [])
  useEffect(() => {
    const mountOverlay = (node) => {
      if (!node) return node
      const root = playerRef.current?.querySelector('.runtime-overlay-root')
      if (root) root.append(node)
      else if (!node.isConnected) document.body.append(node)
      return node
    }
    window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__ = mountOverlay
    return () => {
      if (window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__ === mountOverlay) delete window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__
    }
  }, [])
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    let refitFrame = 0
    let refitting = false
    let viewportKey = ''
    const currentViewportKey = () => {
      const viewport = window.visualViewport
      return [window.innerWidth, window.innerHeight, viewport?.width || 0, viewport?.height || 0].join(':')
    }
    const requestRefit = (force = false) => {
      const nextKey = currentViewportKey()
      if (!force && nextKey === viewportKey) return
      viewportKey = nextKey
      if (refitFrame) return
      const schedule = window.requestAnimationFrame || ((callback) => window.setTimeout(callback, 0))
      refitFrame = schedule(() => {
        refitFrame = 0
        const refit = window.ScreenSetup?.refit
        if (typeof refit !== 'function') return
        refitting = true
        try { refit.call(window.ScreenSetup) } finally { refitting = false }
      })
    }
    const applyFullscreen = (active) => {
      document.body.classList.toggle('fullscreen-active', active)
      if (active) window.ScreenSetup?.lockOrientation?.()
      else window.ScreenSetup?.unlockOrientation?.()
      // A browser locks the screen orientation only in fullscreen: ask again for the current choice.
      const orientation = window.__XIAOCHAO_ORIENTATION__
      if (active && orientation) orientation.request(orientation.requested)
      requestRefit(true)
      setIsFullscreen(active)
      if (active && game.kind === 'flash') {
        playerRef.current?.querySelector('ruffle-player')?.focus({ preventScroll: true })
      }
    }
    const syncFullscreen = () => applyFullscreen(Boolean(fullscreenElement()))
    applyFullscreenRef.current = applyFullscreen
    syncFullscreen()
    const onViewportResize = () => { if (!refitting) requestRefit() }
    // The toolbar can resize the stage without changing the viewport. Refit the game after layout settles.
    const stageObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => { if (!refitting) requestRefit(true) })
      : null
    stageObserver?.observe(stage)
    document.addEventListener('fullscreenchange', syncFullscreen)
    document.addEventListener('webkitfullscreenchange', syncFullscreen)
    window.addEventListener('xiaochao:viewportchange', onViewportResize)
    return () => {
      if (refitFrame) {
        const cancel = window.cancelAnimationFrame || window.clearTimeout
        cancel(refitFrame)
      }
      document.body.classList.remove('fullscreen-active')
      stageObserver?.disconnect()
      document.removeEventListener('fullscreenchange', syncFullscreen)
      document.removeEventListener('webkitfullscreenchange', syncFullscreen)
      window.removeEventListener('xiaochao:viewportchange', onViewportResize)
    }
  }, [])
  // The 「布局方向」 choice turns the whole app (orientation.js); 'auto' follows the device. J2ME asks from its
  // screen.js instead, where a game's own orientation wins over the choice. Leaving the game hands rotation back.
  const requestedOrientation = keypadFamily && game.kind !== 'j2me' ? keypadPrefs.layout : null
  useEffect(() => {
    if (requestedOrientation) requestOrientation(requestedOrientation)
  }, [requestedOrientation])
  useEffect(() => () => requestOrientation('auto'), [])
  // Both floating keypad menu entries open the unified operations tab.
  useEffect(() => {
    const open = (event) => { if (event.detail?.name === 'keypad' || event.detail?.name === 'mapping') openSheet('mapping') }
    window.addEventListener(RUNTIME_SHEET_EVENT, open)
    return () => window.removeEventListener(RUNTIME_SHEET_EVENT, open)
  }, [openSheet])
  // The simulator's own 「恢复默认」 (touch-layout.js, panel.js) bring the floating keypad back too.
  useEffect(() => {
    const reset = () => updateKeypadPrefs(DEFAULT_PLACE)
    window.addEventListener(KEYPAD_RESET_EVENT, reset)
    return () => window.removeEventListener(KEYPAD_RESET_EVENT, reset)
  }, [updateKeypadPrefs])
  useEffect(() => {
    if (nativeBackSignal === lastNativeBackSignal.current) return
    lastNativeBackSignal.current = nativeBackSignal
    if (exitStartedRef.current) return
    if (closeOverlay()) onCancelBack?.()
    else requestBack()
  }, [nativeBackSignal])
  useEffect(() => () => {
    runtimeCleanupRef.current()
    if (fullscreenElement()) exitFullscreen().catch(() => {})
    cleanupRuntimeArtifacts()
  }, [])
  // What is open over the game closes before the game is left: the question to leave it would be under it.
  const closeOverlay = () => {
    // Sheets, questions and menus are layers (native-back.js), the newest on top.
    if (schemes?.capture) schemes.cancelCapture()
    else if (window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__) window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__()
    else return false
    return true
  }
  // The question to leave is a layer like the others: it has the focus, and the back key and Escape answer no.
  const exitBox = useRef(null)
  const stay = () => {
    // Once leaving has begun (saves are being written) it cannot be taken back.
    if (exitStartedRef.current) return
    setConfirming(false)
    const target = exitOpener.current
    requestAnimationFrame(() => {
      if (target?.isConnected) target.focus({ preventScroll: true })
      else focusGame()
    })
    onCancelBack?.()
  }
  useNativeBack(confirming, stay, { escape: true })
  useEffect(() => {
    if (!confirming) return undefined
    exitBox.current?.querySelector('button')?.focus({ preventScroll: true })
    // The newest layer keeps Tab: a sheet below must not pull the focus back.
    question.open = true
    const tab = (event) => keepTab(event, exitBox.current)
    window.addEventListener('keydown', tab)
    return () => {
      question.open = false
      window.removeEventListener('keydown', tab)
    }
  }, [confirming])
  const toggleFullscreen = async () => {
    setFullscreenProblem('')
    // The app already has the whole screen. The WebView's own fullscreen would move the page into another view and
    // reset the activity's orientation on the way in and out, so there only the layout changes.
    if (isEmbeddedHost()) return applyFullscreenRef.current(!isFullscreen)
    try {
      if (fullscreenElement()) await exitFullscreen()
      else {
        // The fullscreen top layer cannot itself be transformed in Chromium. Keep the player inside the
        // fullscreen root so the software orientation fallback can rotate it.
        const fullscreenRoot = document.getElementById('root')
        const request = fullscreenRoot?.requestFullscreen || fullscreenRoot?.webkitRequestFullscreen
        if (!request) { setFullscreenProblem('此浏览器不支持游戏全屏。'); return }
        try {
          await request.call(fullscreenRoot, { navigationUI: 'hide' })
        } catch (_) {
          // Older Android WebViews reject the options object but still support
          // the fullscreen request itself.
          await request.call(fullscreenRoot)
        }
      }
    } catch (_) { setFullscreenProblem('暂时无法切换全屏，请再试一次。') }
  }
  // Ruffle only reads the keyboard while it has the focus, and gives none to keys sent to it: whatever took the focus on
  // the way (a toolbar button, a sheet) hands it back.
  const overlayOpen = Boolean(sheetTab) || adjustingScreen || confirming
  const focusGame = useCallback(() => {
    if (game.kind === 'flash') playerRef.current?.querySelector('ruffle-player')?.focus({ preventScroll: true })
    if (game.kind === 'libretro') {
      const frame = playerRef.current?.querySelector('iframe.libretroFrame')
      try { frame?.focus({ preventScroll: true }) } catch {}
    }
  }, [game.kind])
  const exit = async () => {
    if (exitStartedRef.current) return
    exitStartedRef.current = true
    setLeaving(true)
    exitBox.current?.focus({ preventScroll: true })
    if (game.kind === 'j2me' && window.myflushAll) {
      let timer
      try {
        await new Promise((resolve) => {
          timer = window.setTimeout(resolve, 1500)
          window.myflushAll(resolve)
        })
      } catch (_) {} finally { window.clearTimeout(timer) }
    }
    if (game.kind === 'maopao' && window.MrpSaves?.flush) {
      try {
        await Promise.race([Promise.resolve(window.MrpSaves.flush()), new Promise((resolve) => setTimeout(resolve, 1500))])
      } catch {}
    }
    try { window.__XIAOCHAO_J2ME_CTX && window.__XIAOCHAO_J2ME_CTX.runtime.stop() } catch (_) {}
    try { runtimeCleanupRef.current() } catch (_) {}
    if (fullscreenElement()) exitFullscreen().catch(() => {})
    cleanupRuntimeArtifacts()
    setConfirming(false)
    onBack()
  }
  return (
    <SchemeContext.Provider value={schemes}>
    <div
      ref={playerRef}
      className={`player bplusPlayer${toolbarCollapsed ? ' runtimePlayerToolbarCollapsed' : ''}`}
      data-runtime-orientation={runtimeOrientation}
    >
      <div className={toolbarCollapsed ? 'runtimeToolbar runtimeToolbarCollapsed' : 'runtimeToolbar'} role="toolbar" aria-label="游戏控制"
        style={toolbarCollapsed ? { top: `clamp(calc(var(--safe-area-top, 0px) + 22px), ${toolbarDock.y * 100}%, calc(100% - var(--safe-area-bottom, 0px) - 22px))`, left: toolbarDock.side === 'left' ? 'var(--safe-area-left, 0px)' : 'auto', right: toolbarDock.side === 'right' ? 'var(--safe-area-right, 0px)' : 'auto' } : undefined}
        data-dock={toolbarCollapsed ? toolbarDock.side : undefined}
        inert={confirming ? '' : undefined}
        onClick={(event) => {
        event.stopPropagation()
        // Not for a button pressed with the keyboard, which keeps its place in the toolbar.
        if (event.detail > 0 && !event.target.closest('[aria-haspopup]')) focusGame()
      }}>
        <button type="button" className="runtimeToolbarToggle" onPointerDown={onToolbarPointerDown} onPointerMove={onToolbarPointerMove} onPointerUp={onToolbarPointerEnd} onPointerCancel={onToolbarPointerEnd} onClick={() => {
          if (suppressToolbarClick.current) { suppressToolbarClick.current = false; return }
          setToolbarChoice({ room: toolbarRoom, collapsed: !toolbarCollapsed })
        }} aria-expanded={!toolbarCollapsed} aria-label={toolbarCollapsed ? '展开游戏控制' : '收起游戏控制'} title={toolbarCollapsed ? '展开游戏控制' : '收起游戏控制'}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
            <path d={toolbarCollapsed ? 'M13 9l3 3-3 3' : 'M16 9l-3 3 3 3'} />
          </svg>
        </button>
          {!toolbarCollapsed && <div className="runtimeToolbarContent">
          <Button className="runtimeToolbarButton runtimeToolbarBack" onClick={requestBack} aria-haspopup="dialog" aria-label="返回大厅" title="返回大厅"><LeftOutline aria-hidden="true" /></Button>
          <strong className="runtimeGame" title={game.name || game.file}>{game.name || game.file}</strong>
          <span className="runtimeToolbarSpacer" />
          {keypadFamily && <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={() => updateKeypadPrefs({ visible: !keypadPrefs.visible })} aria-pressed={keypadPrefs.visible} aria-label={keypadPrefs.visible ? '隐藏屏幕键盘' : '显示屏幕键盘'} title={keypadPrefs.visible ? '隐藏屏幕键盘' : '显示屏幕键盘'}><KeyboardIcon off={!keypadPrefs.visible} /></Button>}
          {hasSettings && <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={toggleSheet} aria-expanded={Boolean(sheetTab)} aria-haspopup="dialog" aria-label="设置" title="设置"><SetOutline aria-hidden="true" /></Button>}
          <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={toggleFullscreen} aria-label={isFullscreen ? '退出全屏' : '进入全屏'} title={isFullscreen ? '退出全屏' : '进入全屏'}>{isFullscreen ? <ShrinkOutline aria-hidden="true" /> : <ArrowsAltOutline aria-hidden="true" />}</Button>
        </div>}
      </div>
      <div ref={stageRef} className="playerStage" inert={confirming ? '' : undefined}>
        {/* A game's own 退出游戏 is the player's decision: it leaves at once. The toolbar's back asks first. */}
        {game.kind === 'local-revival' ? <LocalRevivalPlayer onExit={onBack} onCleanupReady={registerRuntimeCleanup} covered={overlayOpen} /> : game.kind === 'j2me' ? <J2MEPlayer game={game} onExit={onBack} onReady={() => setRuntimeReadyFor(game.file)} /> : game.kind === 'flash' ? <FlashPlayer key={`flash:${runtimeEpoch}`} game={game} covered={overlayOpen} screenPlace={screenPlace} onCleanupReady={registerRuntimeCleanup} onExit={onBack} /> : game.kind === 'html5' ? <HTML5Player key={game.file} game={game} onExit={onBack} /> : game.kind === 'libretro' ? <LibretroPlayer key={game.file} game={game} onExit={onBack} /> : <MrpPlayer game={game} onExit={onBack} onReady={() => setRuntimeReadyFor(game.file)} />}
        {adjustingScreen && <ScreenAdjuster place={screenPlace} error={screen.error} onPreview={setScreenDraft} onDone={finishAdjusting}
          box={() => playerRef.current?.querySelector('#display-container, .flashRuffleHost')}
          onSave={(place) => {
            screen.save(place)
            setScreenDraft(null)
          }} />}
      </div>
      <div className="keypadLayer" inert={confirming ? '' : undefined} />
      {fullscreenProblem && <div className="runtimeToolbarNotice" role="status">{fullscreenProblem}</div>}
      <div className="runtime-overlay-root" />
      {/* While closed it keeps the last tab, so the content does not blank out during the closing slide. */}
      {hasSettings && <RuntimeSettingsSheet visible={Boolean(sheetTab)} tab={sheetTab || lastSheetTab} onTabChange={openSheet} onClose={closeSheet}
        getContainer={popupContainer} family={keypadFamily} runtime={game.kind} game={game} emulatorReady={settingsReady} screen={screen} onAdjustScreen={adjustScreen} />}
      {schemes && <>
        <SchemeNotice />
        <RuntimeCapture container={popupContainer} />
      </>}
      {confirming && (
        <div ref={exitBox} className="exitConfirm" role="dialog" aria-modal="true" aria-label="退出当前游戏？" tabIndex={-1}>
          <div className="exitBox">
            <strong>退出当前游戏？</strong>
            <span role={leaving ? 'status' : undefined}>{leaving ? '正在处理存档并退出…' : '当前游戏进度可能尚未保存。'}</span>
            <div>
              <Button className="optionButton" disabled={leaving} onClick={stay}>继续游戏</Button>
              <Button className="optionButton optionDanger" color="danger" fill="outline" disabled={leaving} loading={leaving} onClick={exit}>退出游戏</Button>
            </div>
          </div>
        </div>
      )}
      {refreshing && (
        <div className="exitConfirm" role="dialog" aria-modal="true" aria-label="刷新当前游戏？" tabIndex={-1}>
          <div className="exitBox">
            <strong>刷新当前游戏？</strong>
            <span>刷新会重置模拟器并中断当前游戏，未保存的进度可能丢失。需要保留进度请先到「设置 → 存档」保存。</span>
            <div>
              <Button className="optionButton" onClick={() => setRefreshing(false)}>继续游戏</Button>
              <Button className="optionButton optionDanger" color="danger" fill="outline" onClick={confirmRefresh}>刷新</Button>
            </div>
          </div>
        </div>
      )}
    </div>
    </SchemeContext.Provider>
  )
}

function useNativeBackRequest() {
  const [signal, setSignal] = useState(0)
  const request = useCallback(() => setSignal((value) => value + 1), [])
  return [signal, request]
}

export function isRuntimeFrame() {
  return window.frameElement?.classList.contains('runtimeFrame') && new URLSearchParams(window.location.search).get('runtime-frame') === '1'
}

export function RuntimeFramePage() {
  const { kind, '*': file = '' } = useParams()
  const location = useLocation()
  const query = new URLSearchParams(location.search)
  const [nativeBackSignal, requestBack] = useNativeBackRequest()
  const leave = useCallback(() => window.parent.postMessage(RUNTIME_EXIT_MESSAGE, window.location.origin), [])
  const keepPlaying = useCallback(() => window.parent.postMessage(RUNTIME_CANCEL_EXIT_MESSAGE, window.location.origin), [])
  const name = query.get('name') || file.split('/').pop() || file
  const local = query.get('local') === '1'
  // One object per game, not per render: the players boot the runtime when the game changes, and classic
  // runtime scripts cannot run twice in one document.
  const game = useMemo(() => (GAME_KINDS.has(kind) && file
    ? { kind, file, name, vendor: '', desc: '', size: 0, iconUrl: null, local }
    : null), [kind, file, name, local])

  useLayoutEffect(() => {
    const parent = window.parent
    window.__XIAOCHAO_RN_HOST__ = parent.__XIAOCHAO_RN_HOST__
    window.__XIAOCHAO_RESPONSIVE_INSETS__ = parent.__XIAOCHAO_RESPONSIVE_INSETS__
    const cleanup = installResponsiveContract()
    window.__XIAOCHAO_NATIVE_BACK_REQUEST__ = requestBack
    parent.postMessage(RUNTIME_READY_MESSAGE, window.location.origin)
    return () => {
      delete window.__XIAOCHAO_NATIVE_BACK_REQUEST__
      delete window.__XIAOCHAO_RN_HOST__
      cleanup()
    }
  }, [requestBack])

  return game && FRAME_RUNTIME_KINDS.has(game.kind)
    ? <>
      <Player game={game} nativeBackSignal={nativeBackSignal} onBack={leave} onCancelBack={keepPlaying} />
      <DownloadTray />
    </>
    : null
}

function RuntimeFrame({ route, nativeBackSignal, onBack, onCancelBack }) {
  const frame = useRef(null)
  const lastBackSignal = useRef(nativeBackSignal)
  const pendingBack = useRef(false)
  // The player inside a framed Java/MRP document cannot register the top-level beforeunload dialog; the host window
  // owns the unload guard while the frame is mounted.
  useEffect(() => installGameUnloadGuard(window), [])
  // The frame loads the whole app before its own loading screen can render; cover that time here.
  const [frameReady, setFrameReady] = useState(false)
  const [stalled, setStalled] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const url = new URL(window.location.href)
  url.searchParams.set('runtime-frame', '1')
  url.hash = routePath(route)

  useLayoutEffect(() => {
    const syncInsets = () => {
      const insets = window.__XIAOCHAO_RESPONSIVE_INSETS__
      if (insets) frame.current?.contentWindow?.__XIAOCHAO_RESPONSIVE_HOST__?.setInsets(insets)
    }
    const receive = (event) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return
      if (event.data === RUNTIME_EXIT_MESSAGE) onBack()
      if (event.data === RUNTIME_CANCEL_EXIT_MESSAGE) onCancelBack?.()
      if (event.data?.type === 'xiaochao:runtime-flag') {
        applyFrameStatus(document.body.classList, event.data.name, event.data.active)
      }
      if (event.data === RUNTIME_READY_MESSAGE) {
        clearFrameFailure(document.body.classList)
        setFrameReady(true)
        syncInsets()
        event.source.focus()
        if (pendingBack.current) {
          pendingBack.current = false
          event.source.__XIAOCHAO_NATIVE_BACK_REQUEST__?.()
        }
      }
    }
    window.addEventListener('message', receive)
    window.addEventListener('xiaochao:hostinsets', syncInsets)
    return () => {
      window.removeEventListener('message', receive)
      window.removeEventListener('xiaochao:hostinsets', syncInsets)
    }
  }, [onBack, onCancelBack])

  // Removing the frame does not unmount the player inside it, so the app host's orientation is handed back here.
  useEffect(() => () => {
    document.body.classList.remove('runtimeStarting', 'runtimeFailed', 'runtimeFrameStarting', 'runtimeFrameFailed')
    requestOrientation('auto')
  }, [])

  useEffect(() => {
    if (lastBackSignal.current === nativeBackSignal) return
    lastBackSignal.current = nativeBackSignal
    let requestBack = null
    // A frame that failed to load is the browser's error page, which cannot be looked into.
    try { requestBack = frame.current?.contentWindow?.__XIAOCHAO_NATIVE_BACK_REQUEST__ } catch {}
    if (requestBack) requestBack()
    else if (stalled) onBack()
    else pendingBack.current = true
  }, [nativeBackSignal])

  useEffect(() => {
    if (frameReady) return undefined
    const timer = setTimeout(() => setStalled(true), FRAME_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [frameReady, attempt])
  // Asked to leave while it was still loading: there is nobody in there to ask back.
  useEffect(() => {
    if (stalled && pendingBack.current) onBack()
  }, [stalled])
  const retry = () => {
    setStalled(false)
    setAttempt((value) => value + 1)
  }

  return <>
    <iframe key={attempt} ref={frame} className="runtimeFrame" title={route.game.name} src={url.href} allow="autoplay; fullscreen" />
    {!frameReady && <div className="runtimeFrameBoot">
      {stalled ? <RuntimeFailure message="模拟器没有响应，可能是网络断开了。" onAction={retry} onLeave={onBack} /> : <RuntimeLoading />}
    </div>}
  </>
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** The home greeting is a date and a time-of-day phrase; it never invents a streak or a score. */
function greetingOf(date = new Date()) {
  const hour = date.getHours()
  if (hour < 6) return '夜深了'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

function dateLabelOf(date = new Date()) {
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 · ${WEEKDAYS[date.getDay()]}`
}

export default function App() {
  useEffect(() => installResponsiveContract(), [])
  // A tab opened before the last build keeps the old chunk map. Vite fires this when the lazy page's file is gone;
  // reload once into the current build instead of leaving a blank route.
  useEffect(() => {
    const key = 'xiaochao.chunk-reload'
    const reset = setTimeout(() => { try { sessionStorage.removeItem(key) } catch {} }, 10000)
    const onPreloadError = (event) => {
      let seen = false
      try { seen = sessionStorage.getItem(key) === '1' } catch {}
      if (seen) return
      try { sessionStorage.setItem(key, '1') } catch {}
      event.preventDefault?.()
      reloadPage(window)
    }
    window.addEventListener('vite:preloadError', onPreloadError)
    return () => { clearTimeout(reset); window.removeEventListener('vite:preloadError', onPreloadError) }
  }, [])
  const location = useLocation()
  const params = useParams()
  const navigate = useNavigate()
  const query = new URLSearchParams(location.search)
  const profile = readProfile()
  const [account, setAccount] = useState(readAccount)
  const updateAccountDisplay = useCallback(() => setAccount(readAccount()), [])
  // A failed session refresh also updates the rail while the user stays on the current page.
  useEffect(() => {
    let alive = true
    const storageChanged = (event) => { if (event.key === ACCOUNT_KEY || event.key === null) updateAccountDisplay() }
    window.addEventListener(ACCOUNT_CHANGE_EVENT, updateAccountDisplay)
    window.addEventListener('storage', storageChanged)
    refreshAccount().then((user) => {
      if (!alive) return
      if (user) writeProfile({ name: user.name, avatar: user.avatar })
      updateAccountDisplay()
    })
    return () => {
      alive = false
      window.removeEventListener(ACCOUNT_CHANGE_EVENT, updateAccountDisplay)
      window.removeEventListener('storage', storageChanged)
    }
  }, [updateAccountDisplay])

  // Only the history entry that opened this store can restore its search. The handoff lives in memory.
  const searchHandoff = useRef(null)
  const handoff = searchHandoff.current
  const fromSearch = handoff?.to === location.pathname && location.state?.searchFrom === handoff.from
  const searchResume = location.pathname === '/search' && handoff?.from === location.key ? handoff.resume : null
  useLayoutEffect(() => { if (!fromSearch) searchHandoff.current = null }, [fromSearch, location.key])
  const openStoreFromSearch = (id, term, resume) => {
    const to = '/discover'
    searchHandoff.current = { from: location.key, to, resume }
    requestStoreSearch(id, term)
    navigate(routePath({ type: 'discover', store: id }), { state: { searchFrom: location.key } })
  }
  const [welcome, setWelcome] = useState(() => needsOnboarding())
  useEffect(() => {
    const onKeyDown = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return
      // A game's player owns its input; leave the browser shortcut alone while playing.
      if (location.pathname.startsWith('/play/')) return
      event.preventDefault()
      if (location.pathname === '/search') {
        document.querySelector('.bplusSearchField input')?.focus()
        return
      }
      navigate('/search')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate, location.pathname])
  const routeType = location.pathname === '/stats'
    ? 'stats'
    : location.pathname === '/favorites'
    ? 'favorites'
    : location.pathname === '/achievements'
    ? 'achievements'
    : location.pathname === '/annual'
    ? 'annual'
    : /^\/collections(\/|$)/.test(location.pathname)
    ? 'collections'
    : location.pathname === '/tide'
    ? 'tide'
    : location.pathname === '/about'
    ? 'about'
    : location.pathname === '/privacy'
    ? 'privacy'
    : location.pathname === '/profile'
    ? 'profile'
    : location.pathname === '/search'
    ? 'search'
    : location.pathname === '/home'
    ? 'home'
    : location.pathname === '/discover'
      ? 'discover'
    : location.pathname === '/circle'
      ? 'circle'
    : location.pathname === '/login'
      ? 'login'
    : /^\/saves(\/|$)/.test(location.pathname)
    ? 'saves'
    : /^\/game\//.test(location.pathname)
      ? 'game-detail'
    : /^\/games\//.test(location.pathname)
      ? 'games'
    : location.pathname === '/backup'
      ? 'backup'
    : location.pathname === '/settings'
      ? 'settings'
    : location.pathname === '/me'
      ? 'me'
    : location.pathname === '/device'
      ? 'device'
    : location.pathname === '/notices'
      ? 'notices'
    : location.pathname === '/downloads'
      ? 'downloads'
    : location.pathname === '/netplay'
      ? 'netplay'
    : location.pathname === '/flash-room'
      ? 'flash-room'
    : location.pathname === '/frame-room'
      ? 'frame-room'
    : location.pathname === '/test/keyboard'
    ? 'keyboard-test'
    : /^\/keyboard(\/|$)/.test(location.pathname)
      ? 'keyboard'
    : location.pathname === '/admin'
      ? 'admin'
    : location.pathname.startsWith('/play/')
      ? 'play'
      : location.pathname === '/' ? 'home' : 'library'
  const requestedStore = query.get('store')
  const storeParam = STORE_TABS.has(params.tab) ? params.tab
    : (routeType === 'discover' ? storeIndex(requestedStore) >= 0 : STORE_TABS.has(requestedStore)) ? requestedStore : ''
  const tabParam = params.tab || query.get('tab') || readText('xiaochao-tab') || 'j2me'
  const tab = tabParam === 'libretro' || tabParam === 'fc' ? 'nes' : TAB_IDS.has(tabParam) ? tabParam : 'j2me'
  const gameFile = params['*'] || ''
  const gameName = query.get('name') || gameFile.split('/').pop() || gameFile
  const gameLocal = query.get('local') === '1'
  const gameKind = params.kind
  const gameSource = sourceFromQuery(query)
  const gameSrc = gameSource?.src || ''
  const gameSourceId = gameSource?.sourceId || ''
  const gameSourceUrl = gameSource?.sourceUrl || ''
  const gameStoreCode = gameSource?.storeCode || ''
  // Same object for the same game across renders (see RuntimeFramePage).
  const game = useMemo(() => (routeType === 'play' && GAME_KINDS.has(gameKind) && gameFile
    ? { kind: gameKind, file: gameFile, name: gameName, vendor: '', desc: '', size: 0, iconUrl: String(query.get('icon') || '') || null, local: gameLocal, src: gameSrc, sourceId: gameSourceId, sourceUrl: gameSourceUrl, storeCode: gameStoreCode }
    : null), [routeType, gameKind, gameFile, gameName, gameLocal, gameSrc, gameSourceId, gameSourceUrl, gameStoreCode])
  const route = routeType === 'play' && game
    ? routeForGame(game, query.get('tab') || tab)
    : routeType === 'keyboard-test'
      ? { type: 'keyboard-test' }
      : routeType === 'keyboard'
        ? { type: 'keyboard', scheme: params.scheme || null }
        : routeType === 'admin'
          ? { type: 'admin' }
          : routeType === 'saves'
            ? { type: 'saves' }
            : routeType === 'stats'
              ? { type: 'stats' }
              : routeType === 'profile'
                ? { type: 'profile' }
                : routeType === 'favorites'
                  ? { type: 'favorites' }
                : routeType === 'achievements'
                  ? { type: 'achievements' }
                : routeType === 'annual'
                  ? { type: 'annual' }
                : routeType === 'collections'
                  ? { type: 'collections', id: params.id || '' }
                : routeType === 'tide'
                  ? { type: 'tide' }
                : routeType === 'about'
                  ? { type: 'about' }
                  : routeType === 'privacy'
                    ? { type: 'privacy' }
              : routeType === 'search'
              ? { type: 'search' }
              : routeType === 'game-detail' && GAME_KINDS.has(params.kind) && gameFile
                ? { type: 'game-detail', game: { kind: params.kind, file: gameFile, name: gameName, vendor: String(query.get('vendor') || ''), desc: String(query.get('desc') || ''), size: Number(query.get('size')) || 0, iconUrl: String(query.get('icon') || '') || null, local: gameLocal } }
              : routeType === 'home'
              ? { type: 'home' }
              : routeType === 'discover'
                ? { type: 'discover', store: storeParam }
              : routeType === 'library' && storeParam
                ? { type: 'discover', store: storeParam }
              : routeType === 'circle'
                ? { type: 'circle' }
            : routeType === 'games'
              ? { type: 'games', platform: params.platform || '', gameKey: decodeRouteParam(params.gameKey) }
              : routeType === 'backup'
                ? { type: 'backup' }
            : routeType === 'settings'
              ? { type: 'settings' }
              : routeType === 'me'
                ? { type: 'me' }
                : routeType === 'device'
                  ? { type: 'device' }
                : routeType === 'login'
                  ? { type: 'login' }
                : routeType === 'notices'
                  ? { type: 'notices' }
                  : routeType === 'downloads'
                    ? { type: 'downloads' }
                    : routeType === 'netplay'
                      ? { type: 'netplay' }
                      : routeType === 'flash-room'
                        ? { type: 'flash-room' }
                        : routeType === 'frame-room'
                          ? { type: 'frame-room' }
                          : routeForLibrary(tab)
  const [nativeBackSignal, requestBack] = useNativeBackRequest()
  const mainRef = useRef(null)
  const playing = route.type === 'play'
  const keyboardTest = route.type === 'keyboard-test'
  const keyboardSystem = route.type === 'keyboard'
  const adminPage = route.type === 'admin'
  const savesPage = route.type === 'saves'
  const settingsPage = route.type === 'settings'
  const profilePage = route.type === 'me'
  const devicePage = route.type === 'device'
  const loginPage = route.type === 'login'
  const gamesPage = route.type === 'games'
  const backupPage = route.type === 'backup'
  const noticesPage = route.type === 'notices'
  const downloadsPage = route.type === 'downloads'
  const netplayPage = route.type === 'netplay'
  const flashRoomPage = route.type === 'flash-room'
  const frameRoomPage = route.type === 'frame-room'
  const savesDeep = routeType === 'saves'
    ? { platform: params.platform || '', gameKey: decodeRouteParam(params.gameKey), slot: decodeRouteParam(params.slot) }
    : null
  const directEntryPath = useRef('')
  const directRun = useRef(0)
  const [directOpen, setDirectOpen] = useState(null)
  const pendingDirectPlay = useRef(null)
  // Set while the app itself leaves a play route (exiting a game, or turning a direct link into lobby + game): only
  // navigations the user starts (back button, swipe, native back) go through the exit confirmation. Without it the
  // app's own exit was blocked and turned into another back request, so "退出游戏" never left the game.
  const exitingRef = useRef(false)
  const shouldBlock = useCallback(({ currentLocation, nextLocation }) =>
    !exitingRef.current && currentLocation.pathname.startsWith('/play/') && currentLocation.pathname !== nextLocation.pathname, [])
  const blocker = useBlocker(shouldBlock)

  useEffect(() => {
    if (!playing) {
      exitingRef.current = false
      directEntryPath.current = ''
    }
  }, [playing])

  // One play per game entry, whichever document runs it (frame or app page); leaving the route ends it. A direct
  // link is not one yet: it is first turned into lobby + game entry (below), which then starts the play.
  const playedGame = location.state?.xiaochaoGameEntry ? game : null
  useEffect(() => {
    if (!playedGame) return undefined
    const endTracking = trackPlay(playedGame)
    const stopClock = startPlayClock(playedGame)
    return () => { endTracking(); stopClock() }
  }, [playedGame])

  // The tabs stay mounted once they were opened, in one scroll container: each has its own place in it.
  const lobbyTab = route.type === 'library' ? tab : null
  // A tab change slides the incoming pane in from the side it came from, so switching reads as a transition rather
  // than a cut. Direct manipulation is separate (see the swipe effect): this is the entrance the release leaves.
  const tabIndex = lobbyTab ? TABS.findIndex((item) => item.id === lobbyTab) : -1
  const previousTabIndex = useRef(-1)
  useEffect(() => {
    const from = previousTabIndex.current
    previousTabIndex.current = tabIndex
    // Deliberately not gated on 减少动态: the product owner asked for the tab change to read as a transition. It is a
    // 16px slide over 160ms, not a loop or an entrance the player has to wait for.
    if (tabIndex < 0 || from < 0 || from === tabIndex) return
    const pane = mainRef.current?.querySelector('.pane:not([hidden])')
    if (!pane?.animate) return
    const direction = tabIndex > from ? 1 : -1
    pane.animate([
      { opacity: 0.55, transform: `translateX(${direction * 16}px)` },
      { opacity: 1, transform: 'none' },
    ], { duration: 160, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
  }, [tabIndex])
  // Reading the other platforms in the background makes a tab switch paint games, not a skeleton. Idle, so the
  // visible tab's own list always goes first.
  const libraryOpen = Boolean(lobbyTab)
  useEffect(() => {
    if (!libraryOpen) return undefined
    const idle = globalThis.requestIdleCallback || ((run) => globalThis.setTimeout(run, 300))
    const cancel = globalThis.cancelIdleCallback || globalThis.clearTimeout
    const handle = idle(() => prefetchServerGames())
    return () => cancel(handle)
  }, [libraryOpen])
  const homePage = route.type === 'home'
  const discoverPage = route.type === 'discover'
  const circlePage = route.type === 'circle'
  const statsPage = route.type === 'stats'
  const profileEditPage = route.type === 'profile'
  const aboutPage = route.type === 'about'
  const privacyPage = route.type === 'privacy'
  const favoritesPage = route.type === 'favorites'
  const achievementsPage = route.type === 'achievements'
  const annualPage = route.type === 'annual'
  const collectionsPage = route.type === 'collections'
  const tidePage = route.type === 'tide'
  const searchPage = route.type === 'search'
  const gameDetailPage = route.type === 'game-detail'
  const onboardingShown = welcome && ['home', 'library'].includes(route.type)
  const shellPage = Boolean(lobbyTab) || homePage || discoverPage || netplayPage || circlePage || profilePage
  // Deep pages mount outside the shell. On desktop/tablet the shell stays behind them for the rail; on phones it
  // is hidden and the page is the whole screen.
  const subPageOpen = Boolean(savesPage || settingsPage || downloadsPage || backupPage || noticesPage ||
    flashRoomPage || frameRoomPage || statsPage || profileEditPage || favoritesPage || achievementsPage || annualPage || tidePage ||
    collectionsPage || aboutPage || privacyPage || devicePage || loginPage || gamesPage || keyboardSystem || keyboardTest || adminPage)
  const [openedTabs, setOpenedTabs] = useState([])
  if (lobbyTab && !openedTabs.includes(lobbyTab)) setOpenedTabs([...openedTabs, lobbyTab])
  // 游戏库 returns to the last shelf.
  const lastShelfTab = useRef('j2me')
  useEffect(() => {
    if (lobbyTab) lastShelfTab.current = lobbyTab
  }, [lobbyTab])
  const scrolls = useRef({})
  // Set while a restored offset is still being re-applied to a list whose first paint is shorter than its data.
  const pendingRestore = useRef(null)
  const cancelRestore = useRef(() => {})
  // Home, discover and me share the same scroll container with the library tabs, so each shell page keeps its own place.
  const scrollKey = lobbyTab || (homePage ? 'home' : discoverPage ? 'discover' : netplayPage ? 'netplay' : circlePage ? 'circle' : profilePage ? 'me' : null)
  useLayoutEffect(() => {
    if (!scrollKey) {
      // The hidden lobby lets go of the focus now, not in the middle of the game's player taking it.
      mainRef.current.blur()
      return undefined
    }
    const main = mainRef.current
    const target = scrolls.current[scrollKey] || 0
    let frame = 0
    let timer = 0
    let tries = 0
    let stopped = false
    const stop = () => { stopped = true; clearTimeout(timer); cancelAnimationFrame(frame) }
    const cancel = () => {
      if (pendingRestore.current === scrollKey) pendingRestore.current = null
      stop()
    }
    const restore = () => {
      if (stopped) return
      main.scrollTop = target
      // A list that fills from the network or local storage is shorter on its first paint; the browser clamps that
      // first write. Keep trying for a few seconds so a slow store or local read still lands at the player's place.
      if (target > 0 && Math.abs(main.scrollTop - target) > 1 && tries < 100) {
        tries += 1
        timer = setTimeout(restore, 60)
      } else if (pendingRestore.current === scrollKey) {
        pendingRestore.current = null
      }
    }
    if (target > 0) pendingRestore.current = scrollKey
    restore()
    if (!timer) frame = requestAnimationFrame(restore)
    main.addEventListener('pointerdown', cancel, { passive: true, once: true })
    main.addEventListener('wheel', cancel, { passive: true, once: true })
    main.addEventListener('touchstart', cancel, { passive: true, once: true })
    main.addEventListener('keydown', cancel, { once: true })
    cancelRestore.current = cancel
    // The page scrolls in here, not in the body: without the focus, page and arrow keys would scroll nothing.
    if (!document.activeElement || document.activeElement === document.body) main.focus({ preventScroll: true })
    return () => {
      stop()
      if (pendingRestore.current === scrollKey) pendingRestore.current = null
      if (cancelRestore.current === cancel) cancelRestore.current = () => {}
      main.removeEventListener('pointerdown', cancel)
      main.removeEventListener('wheel', cancel)
      main.removeEventListener('touchstart', cancel)
      main.removeEventListener('keydown', cancel)
    }
  }, [scrollKey])
  const keepScroll = (event) => {
    if (event.target === mainRef.current && mainRef.current.clientHeight && scrollKey && pendingRestore.current !== scrollKey) scrolls.current[scrollKey] = mainRef.current.scrollTop
  }

  useEffect(() => {
    window.__XIAOCHAO_NATIVE_BACK_REQUEST__ = requestBack
    return () => {
      if (window.__XIAOCHAO_NATIVE_BACK_REQUEST__ === requestBack) delete window.__XIAOCHAO_NATIVE_BACK_REQUEST__
    }
  }, [requestBack])

  useEffect(() => {
    if (route.type === 'library') writeText('xiaochao-tab', route.tab)
  }, [route.type, route.tab])

  // Keep the active platform visible instead of leaving it off-screen.
  useEffect(() => {
    if (route.type !== 'library') return undefined
    const frame = requestAnimationFrame(() => {
      const bar = document.querySelector('.bplusPlatformTabs')
      const active = bar?.querySelector('button[aria-current="page"]')
      if (!bar || !active) return
      const barRect = bar.getBoundingClientRect()
      const activeRect = active.getBoundingClientRect()
      const left = activeRect.left - barRect.left
      const right = left + activeRect.width
      if (left < 0) bar.scrollLeft += left - 8
      else if (right > bar.clientWidth) bar.scrollLeft += right - bar.clientWidth + 8
    })
    return () => cancelAnimationFrame(frame)
  }, [route.type, route.tab])

  useEffect(() => {
    if (routeType === 'library' && STORE_TABS.has(params.tab)) {
      navigate(routePath({ type: 'discover', store: params.tab }), { replace: true })
      return
    }
    if (routeType === 'library' && params.tab !== tab) navigate(routePath(routeForLibrary(tab)), { replace: true })
  }, [navigate, params.tab, routeType, tab])

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    requestBack()
  // The blocker itself, not its state: a second back press while the question is open is another one.
  }, [blocker, requestBack])

  // A shared link may name a game this device does not have. Resolve (and, when the link carries a source, download
  // and install) before a player is mounted, so an unavailable game shows this page instead of a runtime failure.
  const resolveDirectPlay = useCallback(async (requested) => {
    const run = ++directRun.current
    const update = (patch) => {
      if (run === directRun.current) setDirectOpen({ status: 'working', game: requested.game, ...patch })
    }
    update({ label: '正在检查本机游戏…' })
    try {
      const resolved = await ensureDirectGame(requested.game, {
        phase: ({ label, jobId }) => update({ label, jobId }),
      })
      if (run !== directRun.current) return
      pendingDirectPlay.current = routePath({ ...requested, game: resolved })
      // Keep the gate up until the lobby has pushed the resolved game entry. Clearing it here could render a player
      // for one commit before that navigation, which is exactly the runtime failure this gate exists to prevent.
      setDirectOpen((current) => ({ ...current, status: 'working', game: requested.game, label: '正在进入游戏…' }))
      // The app's own redirect, not the player leaving a game: without this the blocker stopped it, popped an exit
      // confirmation over a game that had not started, and the lobby navigation that followed relaunched the game.
      exitingRef.current = true
      navigate(routePath(routeForLibrary(requested.tab)), { replace: true })
    } catch (error) {
      if (run !== directRun.current) return
      setDirectOpen({ status: 'error', game: requested.game, message: messageOf(error) })
    }
  }, [navigate])

  const leaveDirectPlay = useCallback(() => {
    directRun.current += 1
    directEntryPath.current = ''
    setDirectOpen(null)
    exitingRef.current = true
    if (blocker.state === 'blocked') {
      blocker.proceed()
      return
    }
    navigate(routePath(routeForLibrary(tab)), { replace: true })
  }, [blocker, navigate, tab])

  const retryDirectPlay = useCallback(() => {
    if (route.type !== 'play') return
    directEntryPath.current = routePath(route)
    resolveDirectPlay(route)
  }, [route, resolveDirectPlay])

  const directPath = route.type === 'play' ? routePath(route) : ''
  const directUnresolved = route.type === 'play' && !location.state?.xiaochaoGameEntry && directEntryPath.current !== directPath
  const directGate = directOpen || (directUnresolved
    ? { status: 'working', game: route.game, label: '正在检查本机游戏…' }
    : null)
  const directBlocking = Boolean(directGate)

  // A launch route that arrives while the page runs (shortcut/App Link hot start). The app host sends an event, never a
  // raw hash write: React Router then owns the navigation, so a running game still gets its exit confirmation and save
  // flush. The page acknowledges the launch so the host stops re-sending it.
  useEffect(() => {
    const launch = (event) => {
      const detail = event.detail || {}
      const target = typeof detail.route === 'string' ? detail.route : ''
      const acknowledge = () => {
        try { window.__XIAOCHAO_RN_HOST__?.send?.('launch.handled', { at: detail.at }) } catch (_) {}
      }
      if (!target.startsWith('/play/')) {
        acknowledge()
        return
      }
      let parsed = null
      try {
        const url = new URL(target, window.location.origin)
        const match = /^\/play\/([^/]+)\/(.+)$/.exec(url.pathname)
        if (match) parsed = { kind: decodeURIComponent(match[1]), file: decodeURIComponent(match[2]) }
      } catch (_) {}
      if (!parsed) {
        acknowledge()
        return
      }
      if (route.type === 'play' && route.game.kind === parsed.kind && route.game.file === parsed.file) {
        // Already on this game. A failed gate can retry; a failed runtime can be reloaded. Otherwise nothing changes.
        if (directOpen?.status === 'error') retryDirectPlay()
        else {
          const frame = document.querySelector('iframe.runtimeFrame')
          let frameFailure = false
          try { frameFailure = Boolean(frame?.contentDocument?.querySelector('.runtimeFailure')) } catch (_) {}
          if (frameFailure) frame?.contentWindow?.location.reload()
          else if (document.querySelector('.runtimeFailure')) reloadPage(window)
        }
        acknowledge()
        return
      }
      if (directBlocking) {
        // No player is mounted yet: switch direct targets without asking to leave a game that never started.
        acknowledge()
        directRun.current += 1
        directEntryPath.current = ''
        exitingRef.current = true
        navigate(target, { replace: true })
        setDirectOpen(null)
        return
      }
      // A sheet/question is a back layer: close it first, then retry. Navigating while it is open would have its
      // native-back handler cancel the target navigation and lose the launch.
      let attempts = 0
      const go = () => {
        const closeLayer = window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__
        if (typeof closeLayer === 'function' && attempts < 4) {
          attempts += 1
          closeLayer()
          setTimeout(go, 200)
          return
        }
        acknowledge()
        // Replacing a running game avoids leaving that game beneath the new one in history, where a later Back
        // would relaunch a game the player already left.
        navigate(target, route.type === 'play' ? { replace: true } : undefined)
      }
      go()
    }
    window.addEventListener('xiaochao:launch', launch)
    return () => window.removeEventListener('xiaochao:launch', launch)
  }, [directBlocking, directOpen, navigate, retryDirectPlay, route])

  // A navigation the app started itself must not keep the blocker suppressed on the page it lands on.
  useEffect(() => { exitingRef.current = false }, [location.key])

  useNativeBack(directBlocking, leaveDirectPlay, { escape: true })

  useEffect(() => {
    if (blocker.state === 'blocked' && directBlocking) leaveDirectPlay()
  }, [blocker, directBlocking, leaveDirectPlay])

  // A game opened by direct link gets a library entry beneath it, so back and exit land in the lobby. The
  // pending game lives in a ref, not in that entry's history state: state survives, and returning to the
  // entry later (back from the game) would launch the game again.
  useEffect(() => {
    const path = route.type === 'play' ? routePath(route) : ''
    if (route.type === 'play' && !location.state?.xiaochaoGameEntry && directEntryPath.current !== path) {
      directEntryPath.current = path
      resolveDirectPlay(route)
      return
    }
    if (route.type === 'library' && pendingDirectPlay.current) {
      const target = pendingDirectPlay.current
      pendingDirectPlay.current = null
      setDirectOpen(null)
      navigate(target, { state: { xiaochaoGameEntry: true, originTab: route.tab } })
    }
  }, [location.state, navigate, resolveDirectPlay, route])

  // The scroll events that follow a flick can still be in flight when a tap leaves the page. Reading the container
  // at the moment of leaving keeps the page's place, which the tab or the game returns to.
  const rememberLobbyScroll = useCallback(() => {
    // While a restored offset is still being re-applied, the container holds a clamped value, not the player's place.
    if (lobbyTab && mainRef.current && pendingRestore.current !== lobbyTab) scrolls.current[lobbyTab] = mainRef.current.scrollTop
  }, [lobbyTab])

  // Tabs replace rather than push: a back gesture leaves the lobby instead of walking through every tab visited.
  function switchTab(id) {
    rememberLobbyScroll()
    // Tapping the tab already on screen returns it to the top, as a native tab bar does.
    if (id === tab && route.type === 'library' && mainRef.current) {
      cancelRestore.current()
      scrolls.current[id] = 0
      mainRef.current.scrollTo({ top: 0, behavior: scrollBehavior() })
      return
    }
    const next = routeForLibrary(id)
    navigate(routePath(next), { replace: true })
    writeText('xiaochao-tab', id)
  }

  // Swipe across the library to move to the next/previous platform, the way a pager works. The tab row itself only
  // slides when the destinations do not fit; this gesture is what "sliding between tabs" means on the content.
  // Touch events, not pointer events: once the browser claims a horizontal pan it stops sending pointermove, while
  // touchmove/touchend keep arriving. A mouse drag is the same gesture for desktop.
  useEffect(() => {
    if (!lobbyTab || !mainRef.current) return undefined
    const el = mainRef.current
    let start = null
    let swallowClick = false
    const blocked = (target) => {
      const node = target instanceof Element ? target : target?.parentElement
      return Boolean(node?.closest?.('input, textarea, select, .bplusPlatformTabs, .bplusDiscoverStoreTabs, .bplusDiscoverSwiper, [data-no-swipe]'))
    }
    const currentPane = () => mainRef.current?.querySelector('.pane:not([hidden])')
    const shift = (px) => {
      const pane = currentPane()
      if (!pane) return
      pane.style.transition = 'none'
      pane.style.transform = px ? `translateX(${px}px)` : ''
    }
    const settle = () => {
      const pane = currentPane()
      if (!pane) return
      if (prefersReducedMotion()) { pane.style.transition = ''; pane.style.transform = ''; return }
      pane.style.transition = 'transform var(--ui-motion-fast) var(--ui-ease-standard)'
      pane.style.transform = ''
      globalThis.setTimeout(() => { pane.style.transition = '' }, 160)
    }
    const begin = (x, y) => { start = { x, y, dragging: false } }
    const moved = (x, y) => {
      if (!start) return
      const dx = x - start.x
      const dy = y - start.y
      if (Math.abs(dy) > 48) { start = null; settle(); return }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        start.dragging = true
        // Follow the finger with resistance: the next tab is one release away, not a cut.
        shift(Math.max(-44, Math.min(44, dx * 0.32)))
      }
    }
    const finish = (x, y) => {
      if (!start) return
      const dx = x - start.x
      const dy = y - start.y
      const dragging = start.dragging
      start = null
      if (dragging) settle()
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.5) return
      const index = TABS.findIndex((item) => item.id === tab)
      const next = TABS[index + (dx < 0 ? 1 : -1)]
      if (!next) return
      // The click that ends the gesture would otherwise open the card under the finger.
      swallowClick = true
      switchTab(next.id)
    }
    const onTouchStart = (event) => {
      const touch = event.touches[0]
      if (event.touches.length !== 1 || blocked(event.target) || !touch) { start = null; return }
      begin(touch.clientX, touch.clientY)
    }
    const onTouchMove = (event) => {
      const touch = event.touches[0]
      if (touch) moved(touch.clientX, touch.clientY)
    }
    const onTouchEnd = (event) => {
      const touch = event.changedTouches[0]
      if (touch) finish(touch.clientX, touch.clientY)
    }
    const onPointerDown = (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      if (blocked(event.target)) { start = null; return }
      begin(event.clientX, event.clientY)
    }
    const onPointerMove = (event) => { if (event.pointerType === 'mouse') moved(event.clientX, event.clientY) }
    const onPointerUp = (event) => { if (event.pointerType === 'mouse') finish(event.clientX, event.clientY) }
    const onClick = (event) => {
      if (!swallowClick) return
      swallowClick = false
      event.preventDefault()
      event.stopPropagation()
    }
    const onCancel = () => { if (start?.dragging) settle(); start = null }
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
    el.addEventListener('touchcancel', onCancel, { passive: true })
    el.addEventListener('pointerdown', onPointerDown, { passive: true })
    el.addEventListener('pointermove', onPointerMove, { passive: true })
    el.addEventListener('pointerup', onPointerUp, { passive: true })
    // No pointercancel here: Chrome cancels the pointer stream as soon as it claims the horizontal pan, while the
    // touch events keep arriving with the real end point.
    el.addEventListener('click', onClick, true)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onCancel)
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('click', onClick, true)
    }
  }, [lobbyTab, tab])

  function startGame(game, options = {}) {
    rememberLobbyScroll()
    const gameTab = { j2me: 'j2me', maopao: 'maopao', flash: 'flash', 'local-revival': 'flash', html5: 'html5', libretro: game.system || game.file.split('.').pop().toLowerCase() }[game.kind]
    const next = routeForGame(game, gameTab || tab)
    const replace = options.replace === true
    // Online store cards need the direct-play resolver to download and install their source before a runtime mounts.
    // Marking an uninstalled remote game as an in-app entry skips that gate and makes Flash try `/flash/<store-code>`.
    if (game.local !== true && game.src) {
      navigate(routePath(next), { replace })
      return
    }
    navigate(routePath(next), { replace, state: { xiaochaoGameEntry: true, originTab: tab } })
  }

  const openFrameRoom = useCallback((options = {}) => {
    const params = new URLSearchParams()
    if (options.mode === 'join') {
      params.set('mode', 'join')
      if (options.room) params.set('room', String(options.room))
      if (options.auto) params.set('auto', '1')
      navigate('/frame-room?' + params.toString(), { state: { joinPass: String(options.pass || '') } })
      return
    }
    params.set('mode', 'create')
    if (options.file) params.set('file', String(options.file))
    if (options.name) params.set('name', String(options.name))
    if (options.local) params.set('local', '1')
    const system = options.system || options.tab || 'nes'
    params.set('system', String(system))
    params.set('tab', String(options.tab || system))
    navigate('/frame-room?' + params.toString())
  }, [navigate])

  const leaveGame = useCallback(() => {
    // Once: a second request (double tap, a back gesture during the exit) would step back past the lobby.
    if (exitingRef.current) return
    const originTab = TAB_IDS.has(location.state?.originTab) ? location.state.originTab : tab
    const next = routeForLibrary(originTab)
    writeText('xiaochao-tab', next.tab)
    // The user's own back navigation is waiting at the blocker: let it through.
    if (blocker.state === 'blocked') return blocker.proceed()
    exitingRef.current = true
    // Entered from the lobby: step back to that entry instead of stacking a second lobby entry on top of it.
    if (location.state?.xiaochaoGameEntry) navigate(-1)
    else navigate(routePath(next), { replace: true })
  }, [blocker, location.state, navigate, tab])
  const cancelBlockedBack = useCallback(() => {
    if (blocker.state === 'blocked') blocker.reset()
  }, [blocker])

  // Changes when a game is installed or removed on any page: every tab reads this device's games again.
  const [localVersion, setLocalVersion] = useState(0)
  const onLocalChange = useCallback(() => {
    setLocalVersion((value) => value + 1)
    window.dispatchEvent(new CustomEvent('xiaochao:local-change'))
  }, [])
  // The download center installs a recovered download outside the store; the library must notice that too.
  useEffect(() => {
    const changed = () => setLocalVersion((value) => value + 1)
    window.addEventListener('xiaochao:local-change', changed)
    return () => window.removeEventListener('xiaochao:local-change', changed)
  }, [])
  const refresher = useRef({})
  // A page opened over the lobby goes back to what it was opened from; opened by its address, to what is above it.
  // Once per page: a double tap would step back past the one below.
  const closing = useRef(false)
  useEffect(() => { closing.current = false }, [location])
  const closeSubPage = useCallback(() => {
    if (closing.current) return
    closing.current = true
    if (window.history.state?.idx > 0) { navigate(-1); return }
    // A cold deep link has no stack: synthesize the page it belongs above instead of the remembered store tab.
    const parent = route.type === 'search' || route.type === 'game-detail' ? '/home'
      : route.type === 'frame-room' ? '/netplay'
      : route.type === 'saves' ? '/me'
      : ['login', 'settings', 'device', 'backup', 'notices', 'downloads', 'stats', 'profile', 'favorites', 'achievements', 'annual', 'collections', 'tide', 'about', 'privacy', 'keyboard', 'admin'].includes(route.type) ? '/me'
      : routePath(route.scheme ? { type: 'keyboard' } : routeForLibrary(tab))
    navigate(parent, { replace: true })
  }, [navigate, route.scheme, route.type, tab])
  const openScheme = useCallback((id) => navigate(routePath({ type: 'keyboard', scheme: id })), [navigate])
  const closeSaves = useCallback(() => {
    if (!savesDeep?.gameKey) { closeSubPage(); return }
    const base = `/saves/${savesDeep.platform}/${encodeURIComponent(savesDeep.gameKey)}`
    // Upward, not a new entry: pushing the parent again makes back alternate between the two pages.
    if (savesDeep.slot) navigate(base, { replace: true })
    else navigate('/saves', { replace: true })
  }, [closeSubPage, navigate, savesDeep])
  const pageLoading = <StatusBanner tone="loading">正在加载页面…</StatusBanner>
  const subPageLoading = (title) => <SubPage title={title} onBack={closeSubPage}>{pageLoading}</SubPage>
  // Refresh again when leaving the admin page, where notices may have just been published.
  const notices = useUpdateNotices(!adminPage)
  const [noticeCenterOpen, setNoticeCenterOpen] = useState(false)
  const showNoticeCenter = Boolean(shellPage && noticeCenterOpen)
  useEffect(() => { if (!shellPage) setNoticeCenterOpen(false) }, [shellPage])

  return <RouteBoundary>
    <div className={"appShell bplus" + (subPageOpen ? ' has-subpage' : '') + (discoverPage ? ' is-discover-page' : '')} hidden={!shellPage && !subPageOpen} inert={onboardingShown ? '' : undefined}>
      <header className="header">
        <div className="headerBar">
          <div className="brand"><BrandMark tile /><div><h1><BrandWordmark /></h1><p className="brandTagline">老游戏，正当潮</p></div></div>
          {homePage && <div className="bplusGreeting">
            <p className="bplusGreetingDate">{dateLabelOf()}</p>
            <p className="bplusGreetingTitle">{greetingOf()}，{profile.name}</p>
          </div>}
          {discoverPage && <h1 className="storePageTitle">游戏商城</h1>}
          {lobbyTab && <h1 className="bplusPageTitle">游戏库</h1>}
          {netplayPage && <h1 className="bplusPageTitle">联机大厅</h1>}
          {circlePage && <h1 className="bplusPageTitle">游戏圈</h1>}
          {profilePage && <h1 className="bplusPageTitle">我的</h1>}
          <div className="bplusHeaderCluster">
            <button type="button" className="bplusGlobalSearch" onClick={() => navigate('/search')} aria-label="搜索游戏">
              <SearchOutline aria-hidden="true" />
              <span className="bplusGlobalSearchText">搜索游戏、平台或商城</span>
              <kbd className="bplusGlobalSearchKey" aria-hidden="true">{SEARCH_SHORTCUT}</kbd>
            </button>
            <div className="headerActions" role="group" aria-label="快捷操作">
              <NoticeCenter notices={notices} open={showNoticeCenter} onOpenChange={setNoticeCenterOpen} />
            </div>
          </div>
        </div>
      </header>
      {(shellPage || subPageOpen) && <BPlusNav active={homePage ? 'home' : discoverPage ? 'discover' : netplayPage ? 'netplay' : circlePage ? 'circle' : profilePage ? 'me' : savesPage ? 'saves' : settingsPage ? 'settings' : 'library'}
        onSelect={(id) => {
          if (id === 'home') navigate('/home', { replace: true })
          else if (id === 'discover') navigate('/discover', { replace: true })
          else if (id === 'library') navigate('/library/' + lastShelfTab.current, { replace: true })
          else if (id === 'netplay') navigate('/netplay', { replace: true })
          else if (id === 'circle') navigate('/circle', { replace: true })
          else if (id === 'saves') navigate('/saves')
          else if (id === 'settings') navigate('/settings')
          else navigate('/me', { replace: true })
        }} />}
      {(shellPage || subPageOpen) && <div className="bplusRailFoot">
        <button type="button" className="bplusRailInstall" aria-label="装到桌面" onClick={() => { void installApp() }}>
          <span className="bplusRailInstallIcon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14" /></svg>
          </span>
          <span className="bplusRailInstallText"><b>装到桌面</b><small>离线也能玩</small></span>
          <span className="bplusRailInstallGo" aria-hidden="true">安装</span>
        </button>
        <button type="button" className="bplusRailUser" aria-label={`${profile.name} · 我的`} onClick={() => navigate('/me')}>
          <PlayerAvatar id={profile.avatar} size={36} className="bplusRailAvatar" />
          <span className="bplusRailUserText"><b>{profile.name}</b><small>{account ? (account.user.username ? '@' + account.user.username : '已登录') : '游客 · 本机存档'}</small></span>
          <span className="bplusRailChev" aria-hidden="true">›</span>
        </button>
      </div>}
      <main ref={mainRef} className="main" tabIndex={-1} inert={subPageOpen ? '' : undefined} onScroll={keepScroll}>
          <DesktopSiteNotice />
          {homePage && <BPlusHome onPlay={startGame} onOpenSaves={() => navigate('/saves')} onOpenLibrary={() => navigate('/library/' + tab)} />}
          {discoverPage && <RefreshablePane onRefresh={() => refresher.current.discover?.() ?? false}><BPlusDiscover initialStore={route.store} localVersion={localVersion} onLocalChange={onLocalChange} refresher={refresher} onPlay={startGame} /></RefreshablePane>}
          {netplayPage && <Suspense fallback={<StatusBanner tone="loading">加载中</StatusBanner>}><NetplayPage
            onPlay={startGame}
            onOpenFlashGames={() => navigate('/library/flash')}
            onOpenClassicGames={() => navigate('/library/nes')}
            onOpenFlashRoom={(room, options = {}) => navigate('/flash-room' + (room ? `?room=${encodeURIComponent(room)}${options.auto ? '&auto=1' : ''}` : ''), { state: { joinPass: String(options.pass || '') } })}
            onOpenFrameRoom={openFrameRoom}
          /></Suspense>}
          {circlePage && <RefreshablePane onRefresh={() => refresher.current.circle?.() ?? false}><CirclePage refresher={refresher} /></RefreshablePane>}
          {profilePage && <Suspense fallback={<StatusBanner tone="loading">加载中</StatusBanner>}><ProfilePage onOpenSaves={() => navigate('/saves')} onOpenSettings={() => navigate('/settings')} onOpenDevice={() => navigate('/device')} onOpenBackup={() => navigate('/backup')} onOpenDownloads={() => navigate('/downloads')} onOpenKeyboard={() => navigate(routePath({ type: 'keyboard' }))} onOpenNotices={() => navigate('/notices')} onOpenNetplay={() => navigate('/netplay')} onOpenFlashRoom={() => navigate('/flash-room')} onOpenStats={() => navigate('/stats')} onEditProfile={() => navigate('/profile')} onOpenLogin={() => navigate('/login')} onOpenCircle={() => navigate('/circle')} onOpenAbout={() => navigate('/about')} onOpenPrivacy={() => navigate('/privacy')} onOpenFavorites={() => navigate('/favorites')} onOpenAchievements={() => navigate('/achievements')} onOpenAnnual={() => navigate('/annual')} onOpenCollections={() => navigate('/collections')} onOpenTide={() => navigate('/tide')} /></Suspense>}

          {fromSearch && <button className="storeReturnSearch" type="button" onClick={closeSubPage}>
            <LeftOutline aria-hidden="true" /> 返回搜索
          </button>}
          {!adminPage && <UpdateNotices notices={notices} popups={Boolean(shellPage) && !showNoticeCenter} />}
          {lobbyTab && TABS.filter(({ id }) => openedTabs.includes(id)).map(({ id }) => {
            const page = { active: id === lobbyTab, localVersion, onLocalChange, refresher }
            return <RefreshablePane key={id} hidden={id !== tab} onRefresh={() => refresher.current[id]?.() ?? true}>
              {id === tab && <nav className="bplusPlatforms" aria-label="游戏平台">
                <div className="bplusPlatformTabs">
                  {TABS.map(({ id, label }) => <button ref={id === tab ? revealTab : null} key={id} type="button" className={id === tab ? 'isActive' : ''} aria-current={id === tab ? 'page' : undefined} onClick={() => switchTab(id)}>{({ j2me: 'Java', maopao: '冒泡', flash: 'Flash', html5: 'HTML5' })[id] || label}</button>)}
                </div>
              </nav>}
              <Library kind={id} onPlay={startGame} onOpenStore={(store) => navigate(routePath({ type: 'discover', store }))} {...page} />
            </RefreshablePane>
          })}
          <Disclaimer active={Boolean(shellPage)} />
      </main>
      <div id={SHELL_ACTIONS_ID} className="appShellActions" />
    </div>
    {keyboardSystem && <Suspense fallback={subPageLoading('键盘')}><KeyboardSystemPage scheme={route.scheme} onOpen={openScheme} onBack={closeSubPage} /></Suspense>}
    {adminPage && <Suspense fallback={subPageLoading('公告管理')}><AdminPage onBack={closeSubPage} /></Suspense>}
    {keyboardTest && <SubPage title="键盘测试" onBack={closeSubPage}><Suspense fallback={pageLoading}><KeyboardTestPage /></Suspense></SubPage>}
    {savesPage && <SubPage title={savesDeep?.slot || '存档中心'} onBack={closeSaves}><Suspense fallback={pageLoading}><SaveCenterPage deep={savesDeep} /></Suspense></SubPage>}
    {settingsPage && <SubPage title="设置" onBack={closeSubPage}><Suspense fallback={pageLoading}><SettingsPage onOpenSaves={() => navigate('/saves')} onOpenProfile={() => navigate('/me')} onOpenBackup={() => navigate('/backup')} onOpenPrivacy={() => navigate('/privacy')} onOpenAbout={() => navigate('/about')} /></Suspense></SubPage>}
    {loginPage && <SubPage title="账号与登录" onBack={closeSubPage}><Suspense fallback={pageLoading}><LoginPage onBack={closeSubPage} onDone={closeSubPage} initialMode={query.get('mode')} /></Suspense></SubPage>}
    {devicePage && <SubPage title="设备详情" onBack={closeSubPage}><Suspense fallback={pageLoading}><DevicePage onOpenSaves={() => navigate('/saves')} onOpenSettings={() => navigate('/settings')} onOpenProfile={() => navigate('/me')} onOpenBackup={() => navigate('/backup')} /></Suspense></SubPage>}
    {gamesPage && <SubPage title="游戏详情" onBack={() => { if (window.history.state?.idx > 0) navigate(-1); else navigate('/saves', { replace: true }) }}><Suspense fallback={pageLoading}><GameDetailPage platform={route.platform} gameKey={route.gameKey} onOpenSaves={() => navigate('/saves')} /></Suspense></SubPage>}
    {backupPage && <SubPage title="备份与恢复" onBack={closeSubPage}><Suspense fallback={pageLoading}><BackupPage onOpenSaves={() => navigate('/saves')} /></Suspense></SubPage>}
    {noticesPage && <SubPage title="公告" onBack={closeSubPage}><Suspense fallback={pageLoading}><NoticesPage /></Suspense></SubPage>}
    {downloadsPage && <SubPage title="下载中心" onBack={closeSubPage}><Suspense fallback={pageLoading}><DownloadsPage /></Suspense></SubPage>}
    {flashRoomPage && <SubPage title="加入房间" onBack={closeSubPage}><Suspense fallback={pageLoading}><FlashNetplayPage key={location.key} invite={query.get('room') || ''} autoJoin={query.get('auto') === '1'} initialPass={location.state?.joinPass || ''} onOpenGames={() => navigate('/netplay')} /></Suspense></SubPage>}
    {frameRoomPage && <SubPage title="加入房间" onBack={closeSubPage}><Suspense fallback={pageLoading}><FrameRoomPage key={location.key} onPlay={(game) => startGame(game, { replace: true })} onLeave={closeSubPage} /></Suspense></SubPage>}
    {playing && !directGate && (FRAME_RUNTIME_KINDS.has(route.game.kind)
      ? <RuntimeFrame key={routePath(route)} route={route} nativeBackSignal={nativeBackSignal} onBack={leaveGame} onCancelBack={cancelBlockedBack} />
      : <Player game={route.game} nativeBackSignal={nativeBackSignal} onBack={leaveGame} onCancelBack={cancelBlockedBack} />)}
    {directGate && <DirectPlayGate direct={directGate} onRetry={retryDirectPlay} onBack={leaveDirectPlay} />}
    {/* A framed runtime carries its own ball inside the frame, where it can stay in the letterbox around the game
        picture. The lobby's ball would sit on top of the frame as a second ball over the emulator. */}
    {!directGate && !(playing && FRAME_RUNTIME_KINDS.has(route.game.kind)) && <DownloadTray />}
    {statsPage && <SubPage title="游戏统计" onBack={closeSubPage}><Suspense fallback={pageLoading}><StatsPage /></Suspense></SubPage>}
    {profileEditPage && <SubPage title="编辑资料" onBack={closeSubPage}><Suspense fallback={pageLoading}><ProfileEditPage onBack={closeSubPage} /></Suspense></SubPage>}
    {favoritesPage && <SubPage title="收藏与想玩" onBack={closeSubPage}><Suspense fallback={pageLoading}><FavoritesPage onPlay={startGame} /></Suspense></SubPage>}
    {achievementsPage && <SubPage title="成就" onBack={closeSubPage}><Suspense fallback={pageLoading}><AchievementsPage onOpenStats={() => navigate('/stats')} /></Suspense></SubPage>}
    {annualPage && <SubPage title="游戏年报" onBack={closeSubPage}><Suspense fallback={pageLoading}><AnnualPage /></Suspense></SubPage>}
    {tidePage && <SubPage title="潮汐值与贴纸" onBack={closeSubPage}><Suspense fallback={pageLoading}><TidePage /></Suspense></SubPage>}
    {collectionsPage && <SubPage title={route.id ? '合集' : '合集'} onBack={() => { if (route.id) navigate('/collections', { replace: true }); else closeSubPage() }}><Suspense fallback={pageLoading}><CollectionsPage id={route.id} onPlay={startGame} onOpen={(value) => navigate(`/collections/${value}`)} onBackToList={() => navigate('/collections', { replace: true })} /></Suspense></SubPage>}
    {aboutPage && <SubPage title="关于" onBack={closeSubPage}><Suspense fallback={pageLoading}><AboutPage onOpenPrivacy={() => navigate('/privacy')} /></Suspense></SubPage>}
    {privacyPage && <SubPage title="隐私说明" onBack={closeSubPage}><Suspense fallback={pageLoading}><PrivacyPage /></Suspense></SubPage>}
    {searchPage && <BPlusSearch key={location.key} onPlay={startGame} onBack={closeSubPage} resume={searchResume} onOpenStore={openStoreFromSearch} />}
    {gameDetailPage && <BPlusGameDetail game={route.game} onPlay={startGame} onBack={closeSubPage} onOpenSaves={() => navigate('/saves')} />}
    {onboardingShown && <Welcome onDone={() => setWelcome(false)} onAccount={(mode) => {
      setWelcome(false)
      navigate('/login?mode=' + mode)
    }} />}
  </RouteBoundary>
}
