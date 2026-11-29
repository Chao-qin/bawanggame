import { useCallback, useEffect, useState } from 'react'
import { Button, DotLoading, Segmented, Tabs } from 'antd-mobile'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { GamepadPanel } from './GamepadPanel.jsx'
import { SchemeManager } from './SchemeManager.jsx'
import { INPUT_ENGINE_URL, KEYBOARD_FAMILIES, keypadPieces, screenKeypad } from './system.js'
import { loadClassic } from '../runtime/loadScript.js'
import { KeypadSettingsFields } from '../runtime/KeypadSettingsFields.jsx'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import './keyboard-system.css'

/** The engine's default bindings per family (runtime/j2me/input-mapping.js is their single source). */
function useEngineDefaults() {
  const [state, setState] = useState({ loading: true, error: '', families: null })
  useEffect(() => {
    let alive = true
    loadClassic(INPUT_ENGINE_URL)
      .then(() => {
        if (!alive) return
        const engine = window.InputMapping
        if (!engine?.family) throw new Error('输入引擎未就绪')
        setState({ loading: false, error: '', families: Object.fromEntries(Object.keys(KEYBOARD_FAMILIES).map((id) => [id, engine.family(id).defaults])) })
      })
      .catch((cause) => { if (alive) setState({ loading: false, error: cause.message || String(cause), families: null }) })
    return () => { alive = false }
  }, [])
  return state
}

const VIEW_OPTIONS = [{ label: '按键方案', value: 'schemes' }, { label: '屏幕键盘', value: 'keypad' }, { label: '手柄', value: 'gamepad' }]

/** Width / height of a layout's key bounds, so the preview box fits the keys without letterboxing. */
function layoutRatio(keys) {
  const left = Math.min(...keys.map((item) => item.x))
  const top = Math.min(...keys.map((item) => item.y))
  const right = Math.max(...keys.map((item) => item.x + item.width))
  const bottom = Math.max(...keys.map((item) => item.y + item.height))
  return (right - left) / (bottom - top)
}

/** The family's chosen screen keyboard, drawn for display only (portrait, as a game shows it below the picture). */
function KeypadPreview({ family }) {
  const [prefs] = useKeypadPrefs(family)
  const layout = keypadPieces(prefs.style, 'portrait')[0]?.layout
  if (!layout) return <p className="keyboardSystemNote">经典键盘只在游戏中显示。</p>
  return <div className="keyboardSystemKeypad" style={{ '--keypad-ratio': layoutRatio(layout.keys) }}>
    <KeyboardCanvas layout={layout} accessibleLabel={`${screenKeypad(prefs.style)?.name || prefs.style}预览`} />
  </div>
}

/** 「键盘」: the key schemes, the on-screen keypad every game starts from, and the gamepad. Display and per-game touch
 *  layouts live in a game's 设置. */
export function KeyboardSystemPage({ onBack }) {
  const engine = useEngineDefaults()
  const [view, setView] = useState('schemes')
  const [openScheme, setOpenScheme] = useState(null)
  const back = useCallback(() => {
    if (view === 'schemes' && openScheme) setOpenScheme(null)
    else onBack()
  }, [view, openScheme, onBack])
  useEffect(() => {
    // The app host's back key closes the open scheme, then returns to the lobby instead of leaving the app.
    window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ = () => { back(); return true }
    return () => { delete window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ }
  }, [back])
  return <section className="keyboardSystem">
    <div className="sectionHeading">
      <div><h2>键盘</h2><p className="keyboardSystemNote">为不同的游戏、屏幕方向和玩法准备多套按键，游戏里随时切换。</p></div>
      <Button className="ghostButton" size="small" fill="outline" onClick={onBack}>返回游戏库</Button>
    </div>
    <Segmented className="keyboardSystemViews" block options={VIEW_OPTIONS} value={view} onChange={setView} />
    {view === 'schemes' && (engine.loading ? <div className="status" role="status"><DotLoading /> 正在读取按键方案…</div>
      : engine.error ? <div className="status statusError" role="alert">按键方案暂不可用：{engine.error}</div>
        : <SchemeManager defaults={engine.families} open={openScheme} onOpen={setOpenScheme} />)}
    {view === 'keypad' && <Tabs>
      {Object.values(KEYBOARD_FAMILIES).map((item) => <Tabs.Tab key={item.id} title={item.name}>
        <section className="keyboardSystemSection" aria-label="屏幕键盘">
          <KeypadPreview family={item.id} />
          <KeypadSettingsFields family={item.id} />
          <p className="keyboardSystemNote">适用于 {item.runtimeLabel}。方案里另外指定了显示或样式时，以方案为准。屏幕方向、画面缩放和单个游戏的键位，在游戏顶栏的「设置」里调整。</p>
        </section>
      </Tabs.Tab>)}
    </Tabs>}
    {view === 'gamepad' && <GamepadPanel />}
  </section>
}
