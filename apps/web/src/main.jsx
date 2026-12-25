import React from 'react'
import { ConfigProvider } from 'antd-mobile'
import zhCN from 'antd-mobile/es/locales/zh-CN'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'
import './mobile-ui.css'
import './motion.css'
import './components/ui-components.css'
import './bplus.css'
import { isRuntimeFrame } from './App.jsx'
import { createApplicationRouter } from './router.jsx'
import { installSelectionGuard } from './selection-guard.js'
import { installOrientationController } from './orientation.js'
import { installTurnedScroll } from './rotated-scroll.js'
import { installAnalytics } from './analytics.js'
import { isEmbeddedHost } from './online.js'
import { installErrorReporting } from './error-reporting.js'
import { installRumble } from './runtime/rumble.js'
import { installRipple } from './ui/ripple.js'
import { installTheme } from './theme.js'
import { requestPersistentStorage } from './storage-persistence.js'

installTheme()
// The library and saves are the player's data: ask the browser to keep them when it is under pressure.
requestPersistentStorage()
installSelectionGuard()
const runtimeFrame = isRuntimeFrame()
// VITE_ANALYTICS_URL: a full URL reports there; 'off' turns reporting off. Unset or empty (a CI variable that was never
// set) reports to this site's own /collect, except in the APK, which has no server of its own and needs a full URL.
const configuredEndpoint = import.meta.env.VITE_ANALYTICS_URL || ''
const endpoint = configuredEndpoint === 'off' ? '' : configuredEndpoint || (new URLSearchParams(location.search).get('host') === 'rn' ? '' : '/collect')
if (!runtimeFrame) installAnalytics(endpoint)
installErrorReporting()
installRumble(window)
// One delegated press effect for every control, so no component has to re-implement a pressed state.
installRipple(window)
// The J2ME / MRP frame turns itself (its own #root) and reaches the app host through the parent's bridge.
installOrientationController()
// While the page is turned, a sheet's scroller takes the finger itself; see rotated-scroll.js.
installTurnedScroll()
const router = createApplicationRouter(runtimeFrame)

function render() {
  createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><RouterProvider router={router} /></ConfigProvider>)
}

async function clearLegacyBrowserState() {
  if (!('serviceWorker' in navigator)) return
  const registrations = await navigator.serviceWorker.getRegistrations()
  await Promise.all(registrations.map(registration => registration.unregister()))
  if ('caches' in window) {
    const keys = await caches.keys()
    await Promise.all(keys.map(key => caches.delete(key)))
  }
}

// LocalJars is a classic runtime script. Load it before React mounts so the
// lobby can list browser-local JARs without a Vite HTML-script warning.
const localJars = document.createElement('script')
localJars.src = '/config/localjars.js'
localJars.onload = render
localJars.onerror = render
document.head.appendChild(localJars)

// 清理旧版本缓存，避免旧的 /app 页面或过期运行时继续被浏览器提供。
if (!runtimeFrame && !import.meta.env.DEV && 'serviceWorker' in navigator) {
  clearLegacyBrowserState().catch(() => {})
  // The app's resources are on the device already; kept across its updates, a copy would only be an old one.
  if (!isEmbeddedHost()) window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
