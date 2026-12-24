import { SYSTEMS } from './platform-tabs.js'
import { useEffect } from 'react'
import { createHashRouter, Navigate, useLocation, useParams, useRouteError } from 'react-router-dom'
import { Button } from 'antd-mobile'
import { BrandMark } from './brand/Brand.jsx'
import { reportError } from './error-reporting.js'
import { reloadPage } from './runtime/refresh-guard.js'
import App, { isRuntimeFrame, RUNTIME_EXIT_MESSAGE, RuntimeFramePage } from './App.jsx'
import { readText } from './storage.js'

const libraryTabs = new Set(['j2me', 'maopao', 'flash', 'html5', 'libretro', 'fc', ...Object.keys(SYSTEMS)])

function RouteFailure() {
  const error = useRouteError()
  useEffect(() => { reportError(error, { kind: 'react', context: 'route' }) }, [error])
  // A full load: what failed may be a part of an older version that the server no longer has.
  const open = (hash) => {
    window.location.hash = hash
    reloadPage(window)
  }
  // A game's frame is not the app: the app takes it away.
  const leave = () => (isRuntimeFrame() ? window.parent.postMessage(RUNTIME_EXIT_MESSAGE, window.location.origin) : open('#/library'))
  return <div className="routeFailure" role="alert">
    <BrandMark />
    <strong>页面加载失败</strong>
    <p>可能是网络断开了，或应用刚刚更新过。</p>
    <div>
      <Button fill="outline" onClick={() => open(window.location.hash)}>重新加载</Button>
      <Button color="primary" onClick={leave}>返回大厅</Button>
    </div>
  </div>
}

function UnknownRoute() {
  const location = useLocation()
  const requestedTab = new URLSearchParams(location.search).get('tab')
  const savedTab = readText('xiaochao-tab')
  const tab = libraryTabs.has(requestedTab) ? requestedTab : libraryTabs.has(savedTab) ? savedTab : 'j2me'
  return <Navigate replace to={`/library/${tab}`} />
}

export function createApplicationRouter(runtimeFrame) {
  const routes = runtimeFrame
    ? [
      { path: '/play/:kind/*', element: <RuntimeFramePage />, errorElement: <RouteFailure /> },
      { path: '*', element: null },
    ]
    : [
      {
        path: '/',
        element: <App />,
        errorElement: <RouteFailure />,
        children: [
          { path: 'home' },
          { path: 'search' },
          { path: 'stats' },
          { path: 'profile' },
          { path: 'favorites' },
          { path: 'achievements' },
          { path: 'annual' },
          { path: 'collections' },
          { path: 'tide' },
          { path: 'collections/:id' },
          { path: 'about' },
          { path: 'privacy' },
          { path: 'discover' },
          { path: 'library/:tab?' },
          { path: 'play/:kind/*' },
          { path: 'saves' },
          { path: 'saves/:platform/:gameKey/:slot?' },
          { path: 'settings' },
          { path: 'me' },
          { path: 'device' },
          { path: 'backup' },
          { path: 'game/:kind/*' },
          { path: 'games/:platform/:gameKey' },
          { path: 'notices' },
          { path: 'downloads' },
          { path: 'netplay' },
          { path: 'flash-room' },
          { path: 'frame-room' },
          { path: 'test/keyboard' },
          { path: 'keyboard' },
          { path: 'keyboard/scheme/:scheme' },
          { path: 'admin' },
          { path: '*', element: <UnknownRoute /> },
        ],
      },
    ]
  return createHashRouter(routes)
}
