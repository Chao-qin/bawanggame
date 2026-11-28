import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, DotLoading, Segmented, Tabs } from 'antd-mobile'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { BindingTable, bindingNotice } from './BindingTable.jsx'
import { getLayout } from './layouts.js'
import {
  bindControl, captureNextControl, gamepadConnected, INPUT_ENGINE_URL, KEYBOARD_FAMILIES, keypadPieces, previewAction,
  readGlobalBindings, screenKeypad, unbindAction, writeGlobalBindings,
} from './system.js'
import { loadClassic } from '../runtime/loadScript.js'
import { FlashKeysFields, KeypadSettingsFields } from '../runtime/KeypadSettingsFields.jsx'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { FLASH_KEYS_DEFAULT_GAME } from '../runtime/flash-keys.js'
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

function useGamepadPresence() {
  const [connected, setConnected] = useState(() => gamepadConnected())
  useEffect(() => {
    const sync = () => setConnected(gamepadConnected())
    window.addEventListener('gamepadconnected', sync)
    window.addEventListener('gamepaddisconnected', sync)
    return () => {
      window.removeEventListener('gamepadconnected', sync)
      window.removeEventListener('gamepaddisconnected', sync)
    }
  }, [])
  return connected
}

const VIEW_OPTIONS = [{ label: '屏幕键盘', value: 'keypad' }, { label: '按键映射', value: 'mapping' }]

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

function BindingEditor({ family, defaults }) {
  const definition = KEYBOARD_FAMILIES[family]
  const [bindings, setBindings] = useState(() => readGlobalBindings(family, defaults))
  const [capturing, setCapturing] = useState('')
  const [notice, setNotice] = useState('')
  const capture = useRef(null)
  // The bindings a finished capture builds on: it resolves after renders the callback didn't see.
  const latest = useRef(bindings)
  latest.current = bindings
  const connected = useGamepadPresence()

  useEffect(() => () => capture.current?.abort(), [])
  const save = (next) => {
    setNotice('')
    setBindings(writeGlobalBindings(family, next))
  }

  const startCapture = useCallback(async (action) => {
    capture.current?.abort()
    const controller = new AbortController()
    capture.current = controller
    setCapturing(action)
    setNotice('')
    const result = await captureNextControl({ signal: controller.signal })
    if (capture.current !== controller) return
    capture.current = null
    setCapturing('')
    if (!result) return
    const current = latest.current
    setNotice(bindingNotice(family, current[result.kind], action, result.control))
    setBindings(writeGlobalBindings(family, { ...current, [result.kind]: bindControl(current[result.kind], action, result.control) }))
  }, [family])
  const cancelCapture = () => {
    capture.current?.abort()
    capture.current = null
    setCapturing('')
  }

  const preview = definition.preview
  return <section className="keyboardSystemSection" aria-label="实体键盘和手柄">
    {family === 'flash' && <h3>实体键盘和手柄</h3>}
    {preview && <div className={`keyboardSystemPreview keyboardSystemPreview-${family}`}>
      <KeyboardCanvas layout={getLayout(preview)} accessibleLabel={`${definition.name}：点按一个键设置它的映射`}
        onKeyDown={(unit) => { const action = previewAction(family, unit); if (action) startCapture(action) }} />
    </div>}
    <BindingTable family={family} actions={definition.actions} bindings={bindings} capturing={capturing} notice={notice}
      status={connected
        ? '已连接手柄。点按上面的键或「设置」，再按下实体键盘或手柄上要用的键。'
        : '未检测到手柄：连接后按任意手柄按键即可识别。点按上面的键或「设置」，再按下要用的键。'}
      onCapture={startCapture} onCancel={cancelCapture}
      onClear={(action) => save({ keyboard: unbindAction(bindings.keyboard, action), gamepad: unbindAction(bindings.gamepad, action) })} />
    <footer className="inputMappingFooter">
      <Button size="small" fill="outline" onClick={() => save({ ...bindings, keyboard: { ...defaults.keyboard } })}>恢复键盘默认</Button>
      <Button size="small" fill="outline" onClick={() => save({ ...bindings, gamepad: { ...defaults.gamepad } })}>恢复手柄默认</Button>
    </footer>
    {family === 'flash' && <p className="keyboardSystemNote">没有绑定的实体键盘按键会直接输入 Flash 游戏。</p>}
  </section>
}

/**
 * 「键盘」: the global keyboard choices every game starts from — each runtime family's on-screen keypad and its key
 * mapping for physical keyboards and gamepads. Display and per-game settings live in a game's 设置.
 */
export function KeyboardSystemPage({ onBack }) {
  const engine = useEngineDefaults()
  const [family, setFamily] = useState('phone')
  const [view, setView] = useState('keypad')
  useEffect(() => {
    // The app host's back key returns to the lobby instead of leaving the app.
    window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ = () => { onBack(); return true }
    return () => { delete window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ }
  }, [onBack])
  return <section className="keyboardSystem">
    <div className="sectionHeading">
      <div><h2>键盘</h2><p className="keyboardSystemNote">屏幕键盘、实体键盘和手柄的全局设置，所有游戏默认使用。</p></div>
      <Button className="ghostButton" size="small" fill="outline" onClick={onBack}>返回游戏库</Button>
    </div>
    <Tabs activeKey={family} onChange={setFamily}>
      {Object.values(KEYBOARD_FAMILIES).map((item) => <Tabs.Tab key={item.id} title={item.name}>
        <p className="keyboardSystemNote">适用于：{item.runtimeLabel}</p>
        <Segmented className="keyboardSystemViews" block options={VIEW_OPTIONS} value={view} onChange={setView} />
        {view === 'keypad' ? <section className="keyboardSystemSection" aria-label="屏幕键盘">
          <KeypadPreview family={item.id} />
          <KeypadSettingsFields family={item.id} />
          <p className="keyboardSystemNote">屏幕方向、画面缩放和单个游戏的键位，在游戏顶栏的「设置」里调整。</p>
        </section> : <>
          {item.id === 'flash' && <section className="keyboardSystemSection" aria-label="动作发送给游戏的按键">
            <h3>动作发送给游戏的按键</h3>
            <FlashKeysFields game={FLASH_KEYS_DEFAULT_GAME} />
          </section>}
          {engine.loading ? <div className="status" role="status"><DotLoading /> 正在读取按键映射…</div>
            : engine.error ? <div className="status statusError" role="alert">按键映射暂不可用：{engine.error}</div>
              : <BindingEditor key={item.id} family={item.id} defaults={engine.families[item.id]} />}
        </>}
      </Tabs.Tab>)}
    </Tabs>
  </section>
}
