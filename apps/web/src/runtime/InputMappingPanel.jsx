import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from 'antd-mobile'
import { BindingTable, bindingNotice } from '../keyboard/BindingTable.jsx'
import { KEYBOARD_FAMILIES } from '../keyboard/system.js'
import { FlashKeysFields } from './KeypadSettingsFields.jsx'

// Shallow-compare two flat binding maps so an unchanged poll does not create a
// fresh object and force a full re-render of the binding rows.
const sameBindings = (a, b) => {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  return keysA.length === keysB.length && keysA.every((key) => a[key] === b[key])
}

const EMPTY_BINDINGS = { keyboard: {}, gamepad: {} }

/** The 设置 sheet's 按键映射 tab for the game being played: its keyboard and gamepad bindings (over the 「键盘」 page's
 *  global ones) and, for Flash, the game key each action sends. */
export function InputMappingPanel({ active, family, game }) {
  const [controller, setController] = useState(null)
  const [bindings, setBindings] = useState(EMPTY_BINDINGS)
  const [capturing, setCapturing] = useState('')
  const [connected, setConnected] = useState(false)
  const [customized, setCustomized] = useState(false)
  const [notice, setNotice] = useState('')
  // Bindings as they were when the capture started, to tell what the new control took over.
  const beforeCapture = useRef(EMPTY_BINDINGS)

  const refresh = useCallback((current) => {
    if (!current) return
    const nextKeyboard = current.keyboardBindings()
    const nextGamepad = current.gamepadBindings()
    setBindings((prev) => (
      sameBindings(prev.keyboard, nextKeyboard) && sameBindings(prev.gamepad, nextGamepad)
        ? prev
        : { keyboard: nextKeyboard, gamepad: nextGamepad }
    ))
    setConnected(current.hasGamepad())
    const own = current.customized?.()
    setCustomized(Boolean(own?.keyboard || own?.gamepad))
  }, [])

  const familyId = controller?.family || family

  useEffect(() => {
    if (!active) {
      setCapturing('')
      setNotice('')
      return undefined
    }
    // A runtime still loading has no controller yet (Flash creates it once the movie is in): pick it up when it comes.
    let current = window.__XIAOCHAO_INPUT_CONTROLLER__ || null
    setController(current)
    const poll = () => {
      const latest = window.__XIAOCHAO_INPUT_CONTROLLER__ || null
      if (latest !== current) {
        // A restarted runtime brings a new controller: a capture waiting on the old one is over.
        current?.cancelCapture()
        setCapturing('')
        current = latest
        setController(latest)
      }
      refresh(current)
    }
    const onBinding = (kind) => (event) => {
      const { action, control } = event.detail || {}
      setCapturing('')
      setNotice(action && control ? bindingNotice(current?.family || family, beforeCapture.current[kind], action, control) : '')
      refresh(current)
    }
    const onKeyboard = onBinding('keyboard')
    const onGamepad = onBinding('gamepad')
    poll()
    // Gamepad presence only needs a slow poll, and only while this tab is shown: a fast no-op poll re-rendered the
    // whole sheet and fought the runtime canvas for main-thread time on mobile.
    const timer = window.setInterval(poll, 1000)
    window.addEventListener('xiaochao:inputbinding', onKeyboard)
    window.addEventListener('xiaochao:gamepadbinding', onGamepad)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('xiaochao:inputbinding', onKeyboard)
      window.removeEventListener('xiaochao:gamepadbinding', onGamepad)
      if (current) current.cancelCapture()
    }
  }, [active, family, refresh])

  const capture = (action) => {
    if (!controller) return
    beforeCapture.current = { keyboard: controller.keyboardBindings(), gamepad: controller.gamepadBindings() }
    setNotice('')
    controller.captureControl(action)
    setCapturing(action)
  }

  const cancel = () => {
    controller?.cancelCapture()
    setCapturing('')
  }

  const clear = (action) => {
    if (!controller) return
    controller.clearKeyboardBinding(action)
    controller.clearGamepadBinding(action)
    setNotice('')
    refresh(controller)
  }

  const reset = () => {
    if (!controller) return
    controller.resetKeyboardBindings()
    controller.resetGamepadBindings()
    setNotice('')
    refresh(controller)
  }

  const status = !controller
    ? '游戏启动后可以设置按键'
    : `${connected ? '已连接手柄' : '未检测到手柄：连接后按任意手柄按键即可识别'} · ${customized ? '本游戏使用单独的映射' : '跟随「键盘」页的全局映射，在这里修改只影响本游戏'}`

  return <>
    {familyId === 'flash' && <section className="runtimeSheetSection">
      <h3>动作发送给游戏的按键</h3>
      <FlashKeysFields game={game} />
    </section>}
    <section className="runtimeSheetSection">
      <h3>实体键盘与手柄</h3>
      <BindingTable
        family={familyId}
        actions={(KEYBOARD_FAMILIES[familyId] || KEYBOARD_FAMILIES.phone).actions}
        bindings={bindings}
        capturing={capturing}
        disabled={!controller}
        status={status}
        notice={notice}
        onCapture={capture}
        onCancel={cancel}
        onClear={clear}
      />
      <footer className="inputMappingFooter">
        <Button size="small" fill="outline" disabled={!controller || !customized} onClick={reset}>恢复为全局映射</Button>
      </footer>
    </section>
  </>
}
