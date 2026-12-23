import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/** One transient confirmation over the page; errors that need reading stay in their inline banner. */
export function NoticeToast({ notice }) {
  const [shown, setShown] = useState(null)
  useEffect(() => {
    if (!notice || notice.failed || !notice.text) {
      setShown(null)
      return undefined
    }
    setShown(notice)
    const timer = setTimeout(() => setShown(null), notice.duration ?? 2600)
    return () => clearTimeout(timer)
  }, [notice])
  if (!shown || typeof document === 'undefined') return null
  return createPortal(<div className="noticeToast" role="status" aria-live="polite">{shown.text}</div>, document.body)
}
