import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, BackHandler, DeviceEventEmitter, findNodeHandle, Image, Linking, NativeModules, Platform, Pressable, requireNativeComponent, Share, StatusBar, Text, View, Vibration } from 'react-native'
import { WebView } from 'react-native-webview'
import type { WebViewErrorEvent, WebViewMessageEvent, WebViewNavigation } from 'react-native-webview/lib/WebViewTypes'
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import * as RNFS from 'react-native-fs'
import { blobToBase64, onlineFiles, startAssetServer, stopAssetServer, webRoot } from './src/host/assetServer'
import { injectedBridge, parseHostMessage, resolveRequestScript, type HostCapability } from './src/host/protocol'
import { loadDeviceId } from './src/host/deviceId'
import { dismissedNotices } from './src/host/dismissedNotices'
import { dispatchHapticMessage } from './src/host/haptics'
import { handleOnlineRequest, type OnlineResult } from './src/host/onlineProxy'
import { dispatchOrientationMessage } from './src/host/orientation'
import { styles } from './src/host/styles'
import { MIN_WEBVIEW_CHROME, openWebViewUpdate, outdatedWebViewVersion } from './src/host/webviewEngine'

const MAX_START_ATTEMPTS = 2
const GeckoBrowserView = Platform.OS === 'android'
  ? requireNativeComponent<{ url: string; initialScript: string; style?: object }>('XiaochaoGeckoBrowser')
  : null
// Downloads are written into the served web root, which only Android copies to writable storage (assetServer.ts);
// rotation needs the native module.
const hostCapabilities: HostCapability[] = [
  ...(Platform.OS === 'android' ? ['online.fetch' as const] : []),
  ...(NativeModules.XiaochaoOrientation ? ['orientation.lock' as const] : []),
  ...(NativeModules.XiaochaoShortcut ? ['shortcut.create' as const] : []),
  'files.share' as const,
]
const deviceIdReady = loadDeviceId(RNFS, `${RNFS.DocumentDirectoryPath}/device-id`)
const closedNotices = dismissedNotices(RNFS, `${RNFS.DocumentDirectoryPath}/dismissed-notices.json`)
const readNotices = dismissedNotices(RNFS, `${RNFS.DocumentDirectoryPath}/read-notices.json`)

function AppContent() {
  const webViewRef = useRef<any>(null)
  const insets = useSafeAreaInsets()
  const [origin, setOrigin] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [bridgeScript, setBridgeScript] = useState(() => injectedBridge(hostCapabilities))
  // A shortcut or App Link may start the app before React does. The initial route waits for that hand-off, so the
  // page's first load already points at the game instead of flashing the lobby.
  const launchRouteRef = useRef('')
  // The timestamp makes tapping the same shortcut twice a new request, so it can be handled even when the route is equal.
  const [launchRequest, setLaunchRequest] = useState<{ route: string; at: number } | null>(null)
  const launchRequestRef = useRef<{ route: string; at: number } | null>(null)
  launchRequestRef.current = launchRequest
  // The route baked into the first page load; its launch request is already applied and must not be re-delivered.
  const originLaunchAt = useRef<number | null>(null)
  const handledLaunchAt = useRef(new Set<number>())
  const [launchReady, setLaunchReady] = useState(Platform.OS !== 'android')
  const [outdatedWebView, setOutdatedWebView] = useState<number | null>(null)
  // 「知道了」 holds until the app restarts; every page load announces itself again (app.ready).
  const webViewWarningDismissed = useRef(false)

  const injectJavaScript = useCallback((script: string) => {
    if (Platform.OS === 'android') {
      const viewTag = findNodeHandle(webViewRef.current)
      if (viewTag != null) NativeModules.XiaochaoGeckoBrowser?.injectJavaScript(viewTag, script)
      return
    }
    webViewRef.current?.injectJavaScript(script)
  }, [])

  // The cold route stays available until the page has actually loaded, so a failed first load retries with the game.
  const finishLaunch = useCallback(() => {
    launchRouteRef.current = ''
    if (launchRequestRef.current && originLaunchAt.current === launchRequestRef.current.at) setLaunchRequest(null)
  }, [])

  const start = useCallback(async () => {
    setError('')
    setOrigin(null)
    try {
      const [nextOrigin, deviceId, dismissed, read] = await Promise.all([startAssetServer(), deviceIdReady, closedNotices.load(), readNotices.load()])
      setBridgeScript(injectedBridge(hostCapabilities, { deviceId, platform: Platform.OS }, { dismissedNotices: dismissed, readNotices: read }))
      // The origin stays the same across launches (fixedPort.ts): the page itself must come from this version of the app,
      // not from the WebView's cache. A launch route rides in the hash, which the site's router reads as a play page.
      const launch = launchRouteRef.current
      setOrigin(`${nextOrigin}/?host=rn&launch=${Date.now().toString(36)}${launch ? '#' + launch : ''}`)
      // The cold-start route is in the URL: remember it as applied, and never replay it on a later retry/reload.
      originLaunchAt.current = launchRequestRef.current?.at ?? null
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : String(startError))
    }
  }, [])

  useEffect(() => {
    if (!launchReady) return undefined
    start().catch(() => {})
    return () => { stopAssetServer().catch(() => {}) }
  }, [launchReady, start])

  // Android delivers a launch route once (initial intent) and again for each shortcut/App Link while the app runs.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined
    let alive = true
    const apply = (route: unknown) => {
      if (!alive || typeof route !== 'string' || !route.startsWith('/play/')) return
      launchRouteRef.current = route
      setLaunchRequest({ route, at: Date.now() })
    }
    const subscription = DeviceEventEmitter.addListener('xiaochaoLaunch', apply)
    const pending = NativeModules.XiaochaoLaunch?.getLaunchRoute?.()
    if (pending && typeof pending.then === 'function') {
      pending.then((route: unknown) => apply(route)).catch(() => {}).finally(() => { if (alive) setLaunchReady(true) })
    } else {
      setLaunchReady(true)
    }
    return () => {
      alive = false
      subscription.remove()
    }
  }, [])

  // An intent that arrives while the app is running is delivered as a page event, not as a raw hash write: the page's
  // router owns the navigation, so leaving a running game still goes through its exit confirmation and save flush.
  // The page acknowledges the launch; until it does, the event is re-sent (a page may still be loading).
  useEffect(() => {
    if (!origin || !launchRequest) return undefined
    const { route, at } = launchRequest
    if (originLaunchAt.current === at || handledLaunchAt.current.has(at)) return undefined
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempts = 0
    const fire = () => {
      if (handledLaunchAt.current.has(at) || attempts >= 4) return
      attempts += 1
      injectJavaScript(`window.dispatchEvent(new CustomEvent('xiaochao:launch', { detail: ${JSON.stringify({ route, at })} })); true;`)
      timer = setTimeout(fire, 1200)
    }
    fire()
    return () => { if (timer) clearTimeout(timer) }
  }, [injectJavaScript, launchRequest, origin])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') injectJavaScript("window.__XIAOCHAO_RN_HOST__?.send('network.state', {active:true}); true;")
      // The page counts play time only while the app is in front (web analytics.js); a backgrounded WebView may keep the page visible.
      if (state === 'active' || state === 'background') injectJavaScript(`window.dispatchEvent(new CustomEvent('xiaochao:hostactive', { detail: ${state === 'active'} })); true;`)
    })
    return () => subscription.remove()
  }, [injectJavaScript, origin])

  const syncInsets = useCallback(() => {
    if (!webViewRef.current) return
    const payload = JSON.stringify({
      version: 1,
      top: insets.top,
      right: insets.right,
      bottom: insets.bottom,
      left: insets.left,
    })
    injectJavaScript(`window.__XIAOCHAO_RN_HOST__?.setInsets(${payload}); true;`)
  }, [injectJavaScript, insets.top, insets.right, insets.bottom, insets.left])

  useEffect(() => {
    if (origin) syncInsets()
  }, [origin, syncInsets])

  const handleBack = useCallback(() => {
    if (!webViewRef.current) return false
    injectJavaScript('window.__XIAOCHAO_NATIVE_BACK__?.(); true;')
    return true
  }, [injectJavaScript])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBack)
    return () => subscription.remove()
  }, [handleBack])

  const handleMessageData = useCallback((raw: string) => {
    const message = parseHostMessage(raw)
    if (!message) return
    if (message.type === 'app.ready') {
      if (Platform.OS === 'ios' && !webViewWarningDismissed.current) setOutdatedWebView(outdatedWebViewVersion((message.payload as { userAgent?: unknown } | undefined)?.userAgent))
      return
    }
    if (message.type === 'launch.handled') {
      const at = (message.payload as { at?: unknown } | undefined)?.at
      if (typeof at === 'number') {
        handledLaunchAt.current.add(at)
        if (launchRequestRef.current?.at === at) setLaunchRequest(null)
      }
      return
    }
    if (message.type === 'notices.dismissed' || message.type === 'notices.read') {
      const store = message.type === 'notices.dismissed' ? closedNotices : readNotices
      store.save((message.payload as { ids?: unknown } | undefined)?.ids).catch(() => {})
      return
    }
    if (message.type === 'haptic') {
      dispatchHapticMessage(message, Vibration)
      return
    }
    if (message.type === 'shortcut.create' && message.id) {
      const id = message.id
      const reply = (result: unknown) => injectJavaScript(resolveRequestScript(id, result))
      const create = NativeModules.XiaochaoShortcut?.create
      if (typeof create !== 'function') {
        reply({ ok: false, error: '这台设备不支持桌面图标' })
        return
      }
      NativeModules.XiaochaoShortcut.create(message.payload).then(reply, (cause: unknown) => reply({ ok: false, error: String(cause) }))
      return
    }
    if (message.type === 'files.share' && message.id) {
      const id = message.id
      const payload = message.payload as { name?: unknown; text?: unknown } | undefined
      const text = typeof payload?.text === 'string' ? payload.text : ''
      const proposed = typeof payload?.name === 'string' ? payload.name : ''
      const name = /^[\w.-]{1,80}$/.test(proposed) ? proposed : 'xiaochao-backup.json'
      const reply = (result: unknown) => injectJavaScript(resolveRequestScript(id, result))
      if (!text) {
        reply({ ok: false, error: 'empty' })
        return
      }
      // Android 10+ cannot write to public Downloads by path. The system document picker asks the player where to put
      // the file (Downloads, Drive, SD card) and the result survives reinstalling the app.
      const fallback = () => {
        const path = `${Platform.OS === 'android' ? RNFS.DownloadDirectoryPath : RNFS.CachesDirectoryPath}/${name}`
        RNFS.writeFile(path, text, 'utf8').then(async () => {
          if (Platform.OS !== 'android') await Share.share({ url: `file://${path}`, title: name })
          reply({ ok: true, path })
        }).catch((cause: unknown) => {
          // A path write can still be refused. The share sheet is the last channel; large text may be rejected by the
          // platform, and that is reported rather than losing the error.
          Share.share({ message: text, title: name }).then(
            () => reply({ ok: true, shared: true }),
            () => reply({ ok: false, error: String(cause) }),
          )
        })
      }
      if (Platform.OS === 'android' && NativeModules.XiaochaoFileSaver?.save) {
        NativeModules.XiaochaoFileSaver.save(name, text).then(
          (uri: string) => reply({ ok: true, uri }),
          (cause: { code?: string } | undefined) => {
            if (cause?.code === 'cancelled') reply({ ok: false, error: 'cancelled' })
            else fallback()
          },
        )
        return
      }
      fallback()
      return
    }
    if (dispatchOrientationMessage(message, NativeModules.XiaochaoOrientation)) return
    if (message.type === 'online.fetch' && message.id) {
      const id = message.id
      const reply = (result: OnlineResult) => injectJavaScript(resolveRequestScript(id, result))
      const path = (message.payload as { path?: unknown } | undefined)?.path
      const root = webRoot()
      if (typeof path !== 'string' || !root) {
        reply({ status: 503, body: { error: 'host_not_ready' } })
        return
      }
      handleOnlineRequest(path, { fetch, files: onlineFiles, webRoot: root, blobToBase64 })
        .then(reply, (cause: unknown) => reply({ status: 502, body: { error: String(cause) } }))
      return
    }
    if (message.type === 'navigation.back' && typeof message.payload === 'object' && message.payload !== null && 'handled' in message.payload && message.payload.handled === false) {
      BackHandler.exitApp()
    }
  }, [injectJavaScript])

  const handleMessage = (event: WebViewMessageEvent) => handleMessageData(event.nativeEvent.data)

  const handleWebError = useCallback((_event: WebViewErrorEvent) => {
    if (attempt + 1 < MAX_START_ATTEMPTS) {
      setAttempt((value) => value + 1)
      start().catch(() => {})
    } else {
      setError('模拟器页面加载失败，请重试。')
    }
  }, [attempt, start])

  useEffect(() => {
    if (Platform.OS !== 'android') return
    const subscription = DeviceEventEmitter.addListener('xiaochaoGeckoBrowserEvent', (event: { viewTag: number; type: string; payload?: { data?: string; success?: boolean; message?: string } }) => {
      if (event.viewTag !== findNodeHandle(webViewRef.current)) return
      if (event.type === 'message' && typeof event.payload?.data === 'string') handleMessageData(event.payload.data)
      if (event.type === 'load' && event.payload?.success) { syncInsets(); setAttempt(0); finishLaunch() }
      if (event.type === 'error') handleWebError({} as WebViewErrorEvent)
    })
    return () => subscription.remove()
  }, [finishLaunch, handleMessageData, handleWebError, origin, syncInsets])

  const handleNavigation = (_state: WebViewNavigation) => {
    // The bundled page is the only allowed origin; game links stay in the WebView.
  }

  // An external page (e.g. a notice's link) opens in the system browser instead of replacing the app.
  const handleShouldStartLoad = (request: { url: string }) => {
    if (!/^https?:\/\//i.test(request.url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(request.url)) return true
    Linking.openURL(request.url).catch(() => {})
    return false
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={[]}>
        <StatusBar barStyle="light-content" />
        <View style={styles.root}>
          {origin && !error ? (
            Platform.OS === 'android' && GeckoBrowserView ? <GeckoBrowserView
              ref={webViewRef}
              url={origin}
              initialScript={bridgeScript}
              style={styles.webView}
            /> : <WebView
              ref={webViewRef}
              source={{ uri: origin }}
              style={styles.webView}
              originWhitelist={['http://localhost:*', 'http://127.0.0.1:*']}
              javaScriptEnabled
              domStorageEnabled
              mediaPlaybackRequiresUserAction={false}
              allowsInlineMediaPlayback
              allowsFullscreenVideo
              // The page scrolls inside its own container; a stretch or bounce of the whole view would drag the fixed bars along.
              overScrollMode="never"
              bounces={false}
              // react-native-webview opens built-in pinch zoom by default; the site blocks zooming itself, so keep
              // Android from re-enabling it (double-tap/pinch would rescale the whole document and expose gaps).
              setBuiltInZoomControls={false}
              setDisplayZoomControls={false}
              contentInsetAdjustmentBehavior="never"
              mixedContentMode="always"
              setSupportMultipleWindows={false}
              injectedJavaScriptBeforeContentLoaded={bridgeScript}
              onMessage={handleMessage}
              onError={handleWebError}
              onNavigationStateChange={handleNavigation}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              onLoadEnd={() => { syncInsets(); setAttempt(0); finishLaunch() }}
            />
          ) : error ? (
            <View style={styles.center}>
              <Text style={styles.title}>模拟器启动失败</Text>
              <Text style={styles.message}>{error}</Text>
              <Pressable style={styles.action} onPress={() => { setAttempt(0); start().catch(() => {}) }}>
                <Text style={styles.actionText}>重试</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.center}>
              <Image style={styles.mark} source={require('./assets/brand-mark.png')} accessible={false} />
              <Text style={styles.title}>小潮霸王</Text>
              <Text style={styles.message}>老游戏，正当潮 · 正在启动…</Text>
            </View>
          )}
          {outdatedWebView !== null && (
            <View style={[styles.banner, { top: insets.top + 8 }]}>
              <Text style={styles.bannerText}>
                系统的网页组件版本过低（当前 {outdatedWebView}，需要 {MIN_WEBVIEW_CHROME} 或更高），部分页面和游戏可能无法运行。请在应用市场更新系统网页组件或系统浏览器。
              </Text>
              <View style={styles.bannerActions}>
                <Pressable style={styles.bannerButton} onPress={() => { openWebViewUpdate(Linking).catch(() => {}) }}>
                  <Text style={styles.actionText}>去更新</Text>
                </Pressable>
                <Pressable style={styles.bannerButton} onPress={() => { webViewWarningDismissed.current = true; setOutdatedWebView(null) }}>
                  <Text style={styles.actionText}>知道了</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
    </SafeAreaView>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  )
}
