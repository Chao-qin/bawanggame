import { useEffect, useRef, useState } from 'react'
import { html5FileUrl, html5Sandbox, html5SaveKey, readHtml5Message, readHtml5Save, writeHtml5Save, HTML5_APP_SOURCE } from '../html5.js'
import { isEmbeddedHost } from '../online.js'
import './html5-player.css'

const storage = () => { try { return window.localStorage } catch { return null } }

/** An HTML5 game in a sandboxed frame. It has scripts but no same-origin access, so this app owns the save and only
 *  answers the bridge messages it understands (/html5/bridge.js). */
export function HTML5Player({ game, onExit }) {
  const frame = useRef(null)
  const [status, setStatus] = useState('loading')
  const [notice, setNotice] = useState('')
  const [origin, setOrigin] = useState('')
  const [originKnown, setOriginKnown] = useState(false)
  const src = originKnown ? html5FileUrl(game.file, origin) : null

  useEffect(() => {
    let alive = true
    // The APK has no /__html5 route: its games are same-origin assets and the sandbox provides isolation.
    if (isEmbeddedHost()) { setOriginKnown(true); return () => { alive = false } }
    fetch('/__html5', { method: 'HEAD' })
      .then((response) => { if (alive) setOrigin(response.headers.get('x-html5-origin') || '') })
      .catch(() => {})
      .finally(() => { if (alive) setOriginKnown(true) })
    return () => { alive = false }
  }, [game.file])

  useEffect(() => {
    if (!src) return undefined
    const receive = (event) => {
      const target = frame.current?.contentWindow
      if (!target || event.source !== target) return
      const message = readHtml5Message(event.data)
      if (!message) return
      if (message.type === 'ready' || message.type === 'save-read') {
        setStatus('ready')
        const current = readHtml5Save(storage()?.getItem(html5SaveKey(game.file)))
        target.postMessage({ source: HTML5_APP_SOURCE, type: 'save-data', payload: current }, '*')
        return
      }
      if (message.type === 'save-write') {
        const store = storage()
        if (!store) { setNotice('本机存储不可用，进度不会保留'); return }
        setNotice(writeHtml5Save(store, game.file, message.payload) ? '' : '保存失败：本机存储空间不足或被禁用')
        return
      }
      if (message.type === 'quit') onExit?.()
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [game.file, onExit, src])

  if (!originKnown) return <div className="html5Stage html5StageError" role="status">正在确认游戏来源…</div>
  if (!src) return <div className="html5Stage html5StageError" role="alert">这个 HTML5 游戏的入口无效。</div>
  return <div className="html5Stage" data-status={status}>
    <iframe
      ref={frame}
      className="html5Frame"
      title={game.name || 'HTML5 游戏'}
      src={src}
      sandbox={html5Sandbox(origin, window.location.origin)}
      allow="gamepad; fullscreen"
      onLoad={() => setStatus('loaded')}
    />
    {notice && <p className="html5Notice" role="alert">{notice}</p>}
  </div>
}