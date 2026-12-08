import { useContext, useEffect, useRef, useState } from 'react'
import { Button } from 'antd-mobile'
import { DeleteOutline } from 'antd-mobile-icons'
import { Fold } from '../components/Fold.jsx'
import { PageBar } from '../components/PageBar.jsx'
import { engineDefaults, useControlNames } from '../keyboard/scheme-hooks.js'
import { isBuiltin, removeQuestion, runtimeLabel, templates } from '../keyboard/schemes.js'
import { ControlPicker } from '../keyboard/KeyPicker.jsx'
import { NameField, OrientationField } from '../keyboard/SchemeFields.jsx'
import { useConfirm } from '../components/use-confirm.js'
import { before } from '../names.js'
import { targetLabel } from '../keyboard/system.js'
import { CaptureHud, SchemeScope, TemplateTiles } from '../keyboard/TriggerEditor.jsx'
import { useKeypadPrefs } from './RuntimeKeypad.jsx'
import { SchemeContext } from './scheme-session.js'

const NOTICE_MS = 1800

/** 设置 → 按键映射 → 按键方案, the tab's second page: the schemes this game can use (switch, rename, delete) and new ones. */
export function SchemeListPage({ getContainer, onBack }) {
  const session = useContext(SchemeContext)
  const { scheme, ready } = session
  const confirm = useConfirm(true, getContainer)
  const remove = async (item) => {
    if (await confirm(removeQuestion(item), '删除')) session.remove(item.id)
  }
  return <div className="schemeListPage">
    <PageBar align="start" title="按键方案" backLabel="返回" onBack={onBack} />
    {session.error && <p className="schemeError" role="alert">{session.error}</p>}
    <section className="runtimeSheetSection">
      <h3>选择本游戏使用的方案</h3>
      <div className="schemePanelList" role="radiogroup" aria-label="切换方案">
        {session.schemes.map((item) => <div className="schemeCardRow" key={item.id}>
          <label className="schemeCard" data-active={item.id === scheme.id || undefined}>
            <input className="schemeRadio" type="radio" name="runtime-scheme" checked={item.id === scheme.id} onChange={() => session.select(item.id)} />
            <span className="schemeCardBody">
              <strong>{item.name}</strong>
              <SchemeScope scheme={item} game={session.game} runtimeName={runtimeLabel(item.runtime)} />
            </span>
            <span className="schemeLamp" aria-hidden="true" />
          </label>
          {!isBuiltin(item) && <button type="button" className="schemeCardDelete" onClick={() => remove(item)} aria-label={`删除方案「${item.name}」`}><DeleteOutline aria-hidden="true" /></button>}
        </div>)}
      </div>
    </section>
    <Fold className="runtimeSheetSection" title={`编辑当前方案「${scheme.name}」`} meta={scheme.game ? '可改名' : '共用方案'}>
      {scheme.game ? <>
        <NameField key={scheme.id} scheme={scheme} keep={session.keep} />
        <OrientationField scheme={scheme} onChange={(orientation) => session.update({ orientation })} />
      </> : <>
        <p className="inputMappingStatus">{before('所有', runtimeLabel(scheme.runtime))}共用，不能改名。要单独设置本游戏，复制一份：</p>
        <Button size="small" fill="outline" disabled={!ready} onClick={session.fork}>复制为本游戏方案</Button>
      </>}
    </Fold>
    <Fold className="runtimeSheetSection" title="新建本游戏方案" meta="从模板开始">
      <TemplateTiles templates={templates(scheme.runtime, engineDefaults(session.family))} disabled={!ready} onPick={session.create} />
      {!ready && <p className="inputMappingStatus">游戏启动后可以新建方案。</p>}
    </Fold>
  </div>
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
