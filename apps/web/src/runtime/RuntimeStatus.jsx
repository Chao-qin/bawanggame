import { ExclamationTriangleOutline } from 'antd-mobile-icons'
import { useEffect } from 'react'
import { BrandMark } from '../brand/Brand.jsx'
import { reloadPage } from './refresh-guard.js'

// The player paints the whole surface while a runtime is starting or has failed, not only the stage box: the stage is
// the player minus the safe-area insets, and the boot/failure layer should read as one screen (mobile-ui.css).
// The flag lives on <body>, not on the React-rendered .player: a re-render (the orientation state settling, the toolbar
// layout changing) rewrites that element's className and would drop an imperatively added class while the boot layer
// is still visible. Body classes are also what the responsive contract already uses for shared player state.
function usePlayerFlag(name) {
  useEffect(() => {
    document.body.classList.add(name)
    // A framed runtime owns its own document; tell the page so the app invitation and the other chrome can yield
    // while the frame is booting or has failed. The parent checks the source and origin before using it.
    if (window.parent !== window) window.parent.postMessage({ type: 'xiaochao:runtime-flag', name, active: true }, window.location.origin)
    return () => {
      document.body.classList.remove(name)
      if (window.parent !== window) window.parent.postMessage({ type: 'xiaochao:runtime-flag', name, active: false }, window.location.origin)
    }
  }, [name])
}

export function RuntimeLoading({ label = '正在准备模拟器…' }) {
  usePlayerFlag('runtimeStarting')
  return <div className="runtimeBoot" role="status" aria-live="polite">
    <span className="runtimeBootMark"><BrandMark className="brandMarkBoot" /></span>
    <span className="runtimeBootLabel">{label}</span>
    <span className="runtimeBootTrack" aria-hidden="true"><i /></span>
  </div>
}

export function RuntimeFailure({ message, onAction, actionLabel = '重试', onLeave }) {
  usePlayerFlag('runtimeFailed')
  return <div className="runtimeFailure" role="alert">
    <div className="runtimeFailureCard">
      <span className="runtimeFailureIcon" aria-hidden="true"><ExclamationTriangleOutline /></span>
      <strong className="runtimeFailureTitle">游戏暂时没有启动</strong>
      <span className="runtimeFailureMessage">{message || '请检查网络后重试。'}</span>
      <div className="runtimeFailureActions">
        {onAction !== null && <button className="runtimeFailureButton" type="button" onClick={onAction || (() => reloadPage(window))}>{actionLabel}</button>}
        {onLeave && <button className="runtimeFailureButton runtimeFailureButtonSecondary" type="button" onClick={onLeave}>返回大厅</button>}
      </div>
    </div>
  </div>
}
