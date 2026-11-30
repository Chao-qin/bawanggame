import { useContext, useEffect, useRef, useState } from 'react'
import { Button, Switch } from 'antd-mobile'
import { DeleteOutline } from 'antd-mobile-icons'
import { engineDefaults, useConnectedPads, useControlNames } from '../keyboard/scheme-hooks.js'
import { isBuiltin, runtimeLabel, schemeGame, templates } from '../keyboard/schemes.js'
import { ControlPicker } from '../keyboard/KeyPicker.jsx'
import { before } from '../names.js'
import { padName, targetLabel } from '../keyboard/system.js'
import { CaptureHud, SchemeScope, TemplateTiles } from '../keyboard/TriggerEditor.jsx'
import { useKeypadPrefs } from './RuntimeKeypad.jsx'
import { runtimeConfirm, RuntimeSheet } from './RuntimeSheet.jsx'
import { SchemeContext } from './scheme-session.js'
import { readRumble, rumbleSupport, testRumble } from './rumble.js'

const NOTICE_MS = 1800

/** The toolbar's scheme button: a gamepad. */
export function SchemeIcon() {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.6a2.6 2.6 0 0 1-4.5 2.2L15.6 15H8.4l-2.2 2.8a2.6 2.6 0 0 1-4.5-2.2L2.6 11a5 5 0 0 1 4.9-4Z" />
    <path d="M8 9.6v3M6.5 11.1h3M15 12.2h.01M17 10h.01" />
  </svg>
}

/** The game's quick panel: switch scheme, show or hide the on-screen keypad, edit the keys, make a scheme for this
 *  game, and see the connected controller. */
export function SchemePanel({ visible, onClose, getContainer, game, onEdit }) {
  const session = useContext(SchemeContext)
  const [prefs, update] = useKeypadPrefs(session.family)
  const pads = useConnectedPads()
  const support = rumbleSupport()
  const rumbleOn = readRumble().enabled
  const { scheme, ready } = session
  const remove = async (item) => {
    const shared = item.game ? '' : `${before('其他', runtimeLabel(item.runtime))}也不能再用它。`
    if (await runtimeConfirm(`删除方案「${item.name}」？${shared}`, '删除', getContainer)) session.remove(item.id)
  }
  return <RuntimeSheet visible={visible} onClose={onClose} title="按键方案" getContainer={getContainer}>
    <div className="runtimeSheetScroll schemePanel">
      {session.error && <p className="schemeError" role="alert">{session.error}</p>}
      <div className="schemePanelList" role="radiogroup" aria-label="切换方案">
        {session.schemes.map((item) => <div className="schemeCardRow" key={item.id}>
          <label className="schemeCard" data-active={item.id === scheme.id || undefined}>
            <input className="schemeRadio" type="radio" name="runtime-scheme" checked={item.id === scheme.id} onChange={() => session.select(item.id)} />
            <span className="schemeCardBody">
              <strong>{item.name}</strong>
              <SchemeScope scheme={item} game={schemeGame(game)} runtimeName={runtimeLabel(item.runtime)} />
            </span>
            <span className="schemeLamp" aria-hidden="true" />
          </label>
          {!isBuiltin(item) && <button type="button" className="schemeCardDelete" onClick={() => remove(item)} aria-label={`删除方案「${item.name}」`}><DeleteOutline aria-hidden="true" /></button>}
        </div>)}
      </div>
      <div className="schemePanelRow">
        <span>屏幕键盘{scheme.keypad.visible != null && <small>由当前方案决定，在这里切换会存到方案里</small>}</span>
        <Switch checked={prefs.visible} onChange={(value) => update({ visible: value })} aria-label="屏幕键盘" />
      </div>
      <div className="schemePanelRow">
        <span>手柄<small>{pads.length ? pads.map((pad) => padName(pad.id)).join('、') : '未检测到。连接后按一下手柄上的任意键'}</small></span>
        <Button size="small" fill="outline" disabled={!support.rumble || !rumbleOn} onClick={() => testRumble()}>{pads.length && !support.rumble ? '不支持震动' : pads.length && !rumbleOn ? '震动已关闭' : '试一下震动'}</Button>
      </div>
      <Button className="schemePanelEdit" block color="primary" disabled={!ready} onClick={onEdit}>编辑按键</Button>
      <section className="runtimeSheetSection">
        <h3>为本游戏新建方案</h3>
        <TemplateTiles templates={templates(scheme.runtime, engineDefaults(session.family))} disabled={!ready} onPick={session.create} />
        {!ready && <p className="inputMappingStatus">游戏启动后可以新建和编辑方案。</p>}
      </section>
    </div>
  </RuntimeSheet>
}

/** Names the scheme for a moment when it changes while playing (a switch, or another one taking over on rotation);
 *  says what could not be saved, as the toolbar can fail with no panel open. */
export function SchemeNotice() {
  const { scheme, error, failures } = useContext(SchemeContext)
  const [notice, setNotice] = useState(null)
  const shown = useRef(scheme.id)
  useEffect(() => {
    const switched = shown.current !== scheme.id
    shown.current = scheme.id
    // An error that no longer holds goes at once.
    if (!switched && !error) {
      setNotice(null)
      return undefined
    }
    setNotice(error ? { text: error, failed: true } : { text: scheme.name, failed: false })
    const timer = setTimeout(() => setNotice(null), error ? NOTICE_MS * 2 : NOTICE_MS)
    return () => clearTimeout(timer)
  }, [scheme.id, error, failures])
  return <div className="schemeNotice" role="status">
    {notice && <span key={notice.text} data-failed={notice.failed || undefined}><i className="schemeLamp" aria-hidden="true" />{notice.text}</span>}
  </div>
}

/** The capture in progress, while the sheets are out of the way, and the list to pick a key from instead. */
export function RuntimeCapture({ container }) {
  const session = useContext(SchemeContext)
  const names = useControlNames(session.family)
  const [prefs] = useKeypadPrefs(session.family)
  const [choosing, setChoosing] = useState(null)
  const choose = () => {
    setChoosing(session.capture.action)
    session.cancelCapture()
  }
  return <>
    {session.capture && <CaptureHud runtime={session.scheme.runtime} action={session.capture.action} controls={session.capture.controls}
      names={names} onCancel={session.cancelCapture} onChoose={choose} screenKeys={prefs.visible} container={container()} />}
    <ControlPicker open={Boolean(choosing)} title={choosing ? `用哪个键按「${targetLabel(session.family, choosing)}」？` : ''} family={session.family} names={names}
      onClose={() => setChoosing(null)} getContainer={container}
      onPick={(control) => {
        session.addControl(choosing, control)
        setChoosing(null)
      }} />
  </>
}
