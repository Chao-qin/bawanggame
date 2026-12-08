import { useEffect, useRef, useState } from 'react'
import { Button, DotLoading, Segmented, Toast } from 'antd-mobile'
import { SubPage } from '../components/SubPage.jsx'
import { explain } from '../readable.js'
import { loadClassic } from '../runtime/loadScript.js'
import { GamepadPanel } from './GamepadPanel.jsx'
import { KeypadGallery } from './KeypadGallery.jsx'
import { useSchemesVersion } from './scheme-hooks.js'
import { NewSchemeSheet, SchemeManager } from './SchemeManager.jsx'
import { SchemePage } from './SchemePage.jsx'
import { getScheme, selectScheme } from './schemes.js'
import { INPUT_ENGINE_URL, KEYBOARD_FAMILIES } from './system.js'
import './schemes.css'
import './keyboard-system.css'

/** The engine's default bindings per family (runtime/j2me/input-mapping.js is their single source). */
function useEngineDefaults() {
  const [state, setState] = useState({ loading: true, error: '', families: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    setState({ loading: true, error: '', families: null })
    loadClassic(INPUT_ENGINE_URL)
      .then(() => {
        if (!alive) return
        const engine = window.InputMapping
        if (!engine?.family) throw new Error('输入引擎未就绪')
        setState({ loading: false, error: '', families: Object.fromEntries(Object.keys(KEYBOARD_FAMILIES).map((id) => [id, engine.family(id).defaults])) })
      })
      .catch((cause) => { if (alive) setState({ loading: false, error: explain(cause, '请检查网络后重试。', 'input engine'), families: null }) })
    return () => { alive = false }
  }, [attempt])
  return { ...state, retry: () => setAttempt((value) => value + 1) }
}

// Three things, not three names for the same thing: a scheme says when it applies, the screen keyboard says what is
// drawn over the picture, and the physical gamepad is hardware (connection and rumble), not an on-screen style.
const VIEW_OPTIONS = [{ label: '按键方案', value: 'schemes' }, { label: '屏幕键盘', value: 'keypad' }, { label: '实体手柄', value: 'gamepad' }]
// Short enough for a 320px screen: 「Java 游戏、冒泡游戏」 becomes 「Java、冒泡」.
const FAMILY_OPTIONS = Object.values(KEYBOARD_FAMILIES).map(({ id, runtimeLabel }) => ({ label: runtimeLabel.replace(/ ?游戏/g, ''), value: id }))

/** 「键盘」: every key scheme, every on-screen keyboard, and the gamepad. `scheme`: the id of the one open in a page of its
 *  own, over this one. Display and per-game touch layouts live in a game's 设置. */
export function KeyboardSystemPage({ scheme: openId, onOpen, onBack }) {
  const engine = useEngineDefaults()
  useSchemesVersion()
  const [view, setView] = useState('schemes')
  const [family, setFamily] = useState('phone')
  const [newRuntime, setNewRuntime] = useState(null)
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const keep = (result) => {
    setError(result.error)
    // The list may be scrolled past the message.
    if (!result.ok) Toast.show({ content: result.error, duration: 3000 })
    return result.ok
  }
  const opened = openId ? getScheme(openId) : null
  const ready = Boolean(engine.families)
  // Deleted on its own page, which is about to close.
  const removed = useRef(null)
  if (removed.current !== openId) removed.current = null
  const missing = removed.current === openId ? null : <div className="status" role="status">这个方案已经不存在了。</div>
  const waiting = engine.error ? <div className="status statusError" role="alert">按键映射暂不可用：{engine.error} <Button size="small" fill="outline" onClick={engine.retry}>重试</Button></div>
    : <div className="status" role="status"><DotLoading /> 正在读取按键映射…</div>
  // A page left or covered has nothing open over it.
  useEffect(() => setNewRuntime(null), [openId, view])
  useEffect(() => setError(''), [openId])
  return <>
    <SubPage title="键盘" hidden={Boolean(openId)} scrollKey={`${view}|${family}|${view === 'schemes' ? filter : ''}`} onBack={onBack}
      actions={view === 'schemes' && ready && <Button className="subPageAction" fill="none" onClick={() => setNewRuntime(filter === 'all' ? 'j2me' : filter)}>新建方案</Button>}
      tabs={<div className="keyboardSystem"><Segmented block options={VIEW_OPTIONS} value={view} onChange={setView} /></div>}>
      <div className="keyboardSystem">
        {view === 'schemes' && (ready ? <SchemeManager filter={filter} onFilter={setFilter} error={error} onOpen={onOpen} onNew={setNewRuntime} /> : waiting)}
        {view === 'keypad' && <>
          <Segmented block options={FAMILY_OPTIONS} value={family} onChange={setFamily} />
          <KeypadGallery key={family} family={family} />
        </>}
        {view === 'gamepad' && <GamepadPanel />}
      </div>
    </SubPage>
    {openId && (opened && ready
      ? <SchemePage key={opened.id} scheme={opened} defaults={engine.families} error={error} keep={keep} onBack={onBack} onOpen={onOpen} onRemove={() => { removed.current = opened.id }} />
      : <SubPage title="按键映射" onBack={onBack}>{opened ? waiting : missing}</SubPage>)}
    {ready && <NewSchemeSheet runtime={newRuntime} defaults={engine.families} onClose={() => setNewRuntime(null)} onCreated={(scheme) => {
      setNewRuntime(null)
      // A scheme made for one game takes over from whatever that game used, as it does when created in the game; a
      // scheme for a whole game type is not in use until it is made the default. Say which one happened.
      const activated = !scheme.game || keep(selectScheme({ runtime: scheme.runtime, game: scheme.game, orientation: scheme.orientation }, scheme.id))
      onOpen(scheme.id)
      if (activated) Toast.show({ content: scheme.game ? `已为「${scheme.gameName || scheme.game}」启用「${scheme.name}」` : `已新建「${scheme.name}」；在游戏里切换，或设为默认后使用`, duration: 3000 })
    }} />}
  </>
}
