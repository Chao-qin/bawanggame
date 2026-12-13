import { useEffect, useRef } from 'react'
import { BrandMark } from '../brand/Brand.jsx'

// The player paints the whole surface while a runtime is starting or has failed, not only the stage box: the stage is
// the player minus the safe-area insets, and the boot/failure layer should read as one screen (mobile-ui.css).
function usePlayerFlag(name) {
  const ref = useRef(null)
  useEffect(() => {
    const player = ref.current?.closest?.('.player')
    player?.classList.add(name)
    return () => player?.classList.remove(name)
  }, [name])
  return ref
}

export function RuntimeLoading({ label = '正在准备模拟器…' }) {
  const ref = usePlayerFlag('runtimeStarting')
  return <div ref={ref} className="runtimeBoot" role="status" aria-live="polite"><BrandMark className="brandMarkBoot" /><span>{label}</span></div>
}

export function RuntimeFailure({ message, onAction, actionLabel = '重新加载', onLeave }) {
  const ref = usePlayerFlag('runtimeFailed')
  return <div ref={ref} className="runtimeFailure" role="alert">
    <strong>模拟器资源加载失败</strong>
    <span>{message || '请重试。'}</span>
    <button className="runtimeFailureButton" type="button" onClick={onAction || (() => window.location.reload())}>{actionLabel}</button>
    {onLeave && <button className="runtimeFailureButton" type="button" onClick={onLeave}>返回大厅</button>}
  </div>
}
