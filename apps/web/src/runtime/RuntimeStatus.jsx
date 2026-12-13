import { useEffect } from 'react'
import { BrandMark } from '../brand/Brand.jsx'

// The player paints the whole surface while a runtime is starting or has failed, not only the stage box: the stage is
// the player minus the safe-area insets, and the boot/failure layer should read as one screen (mobile-ui.css).
// The flag lives on <body>, not on the React-rendered .player: a re-render (the orientation state settling, the toolbar
// layout changing) rewrites that element's className and would drop an imperatively added class while the boot layer
// is still visible. Body classes are also what the responsive contract already uses for shared player state.
function usePlayerFlag(name) {
  useEffect(() => {
    document.body.classList.add(name)
    return () => document.body.classList.remove(name)
  }, [name])
}

export function RuntimeLoading({ label = '正在准备模拟器…' }) {
  usePlayerFlag('runtimeStarting')
  return <div className="runtimeBoot" role="status" aria-live="polite"><BrandMark className="brandMarkBoot" /><span>{label}</span></div>
}

export function RuntimeFailure({ message, onAction, actionLabel = '重新加载', onLeave }) {
  usePlayerFlag('runtimeFailed')
  return <div className="runtimeFailure" role="alert">
    <strong>模拟器资源加载失败</strong>
    <span>{message || '请重试。'}</span>
    <button className="runtimeFailureButton" type="button" onClick={onAction || (() => window.location.reload())}>{actionLabel}</button>
    {onLeave && <button className="runtimeFailureButton" type="button" onClick={onLeave}>返回大厅</button>}
  </div>
}