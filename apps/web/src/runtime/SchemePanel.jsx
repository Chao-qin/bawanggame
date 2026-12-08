import { useContext, useEffect, useRef, useState } from 'react'
import { Button } from 'antd-mobile'
import { DeleteOutline } from 'antd-mobile-icons'
import { Fold } from '../components/Fold.jsx'
import { PageBar } from '../components/PageBar.jsx'
import { useConfirm } from '../components/use-confirm.js'
import { engineDefaults, useControlNames } from '../keyboard/scheme-hooks.js'
import { duplicateScheme, isBuiltin, removeQuestion, removeTrigger, RESET_NOTE, runtimeLabel, templates } from '../keyboard/schemes.js'
import { NameField, OrientationField } from '../keyboard/SchemeFields.jsx'
import { ScreenKeysEditor } from '../keyboard/ScreenKeysEditor.jsx'
import { ControlPicker } from '../keyboard/KeyPicker.jsx'
import { CaptureHud, SchemeScope, TemplateTiles, TriggerEditor } from '../keyboard/TriggerEditor.jsx'
import { KEYBOARD_FAMILIES, targetLabel } from '../keyboard/system.js'
import { before } from '../names.js'
import { DEFAULT_PLACE, effectiveOpacity } from './keypad-prefs.js'
import { keypadOf } from './KeypadSettingsFields.jsx'
import { useKeypadPrefs } from './RuntimeKeypad.jsx'
import { SchemeContext } from './scheme-session.js'

const NOTICE_MS = 1800

/** What the player sees first in 设置 → 按键方案: the scheme in use as a bar, then every scheme this game can use, then
 *  the templates to make another. Tapping a row opens that scheme's own page. */
export function SchemeListPage({ getContainer, onOpen }) {
  const session = useContext(SchemeContext)
  const { scheme, ready } = session
  const confirm = useConfirm(true, getContainer)
  const remove = async (item) => {
    if (await confirm(removeQuestion(item), '删除')) session.remove(item.id)
  }
  const others = session.schemes.filter((item) => item.id !== scheme.id)
  return <div className="schemeListPage">
    {session.error && <p className="schemeError" role="alert">{session.error}</p>}
    <button type="button" className="schemeEntry" onClick={() => onOpen(scheme.id)} aria-label={`当前按键方案：${scheme.name}，查看详情`}>
      <span className="schemeEntryLabel">当前方案</span>
      <span className="schemeCardBody">
        <strong>{scheme.name}</strong>
        <SchemeScope scheme={scheme} game={session.game} runtimeName={runtimeLabel(scheme.runtime)} />
      </span>
      <span className="schemeEntryAction">详情 ›</span>
    </button>
    <section className="runtimeSheetSection">
      <h3>其他方案</h3>
      {others.length ? <div className="schemePanelList" role="list" aria-label="按键方案">
        {others.map((item) => <div className="schemeCardRow" key={item.id} role="listitem">
          <button type="button" className="schemeCard" onClick={() => onOpen(item.id)} aria-label={`查看方案「${item.name}」`}>
            <span className="schemeCardBody">
              <strong>{item.name}</strong>
              <SchemeScope scheme={item} game={session.game} runtimeName={runtimeLabel(item.runtime)} />
            </span>
            <span className="schemeLamp" aria-hidden="true" />
          </button>
          {!isBuiltin(item) && <button type="button" className="schemeCardDelete" onClick={() => remove(item)} aria-label={`删除方案「${item.name}」`}><DeleteOutline aria-hidden="true" /></button>}
        </div>)}
      </div> : <p className="inputMappingStatus">还没有其他方案；可以在下面新建。</p>}
    </section>
    <Fold className="runtimeSheetSection" title="新建本游戏方案" meta="从模板开始">
      <TemplateTiles templates={templates(scheme.runtime, engineDefaults(session.family))} disabled={!ready} onPick={session.create} />
      {!ready && <p className="inputMappingStatus">游戏启动后可以新建方案。</p>}
    </Fold>
  </div>
}

/** Size and opacity are stored once per screen keyboard, not per scheme; say so and show the values that apply now. */
function DisplaySummary({ family, scheme }) {
  const [prefs] = useKeypadPrefs(family)
  const opacity = Math.round(effectiveOpacity(prefs, family) * 100)
  const scale = Math.round(prefs.scale * 100)
  const style = scheme.keypad.style ? keypadOf(scheme.keypad.style) : null
  return <dl className="schemeSummary">
    <div><dt>生效范围</dt><dd>{scheme.game ? `只在「${scheme.gameName || scheme.game}」` : before('所有', runtimeLabel(scheme.runtime))}{scheme.orientation ? ` · ${scheme.orientation === 'portrait' ? '竖屏' : '横屏'}` : ''}</dd></div>
    <div><dt>键盘样式</dt><dd>{style ? style.name : `跟随设置（${keypadOf(prefs.style)?.name || '未选择'}）`}</dd></div>
    <div><dt>显示</dt><dd>{scheme.keypad.visible == null ? '跟随设置' : scheme.keypad.visible ? '总是显示' : '隐藏'}</dd></div>
    <div><dt>大小</dt><dd>{scale}%<small>浮空键盘生效，在「屏幕键盘」统一调整</small></dd></div>
    <div><dt>透明度</dt><dd>{prefs.opacity === 'auto' ? `自动（当前 ${opacity}%）` : `${opacity}%`}<small>嵌入时不透明，浮空时按这个值</small></dd></div>
  </dl>
}

/** One scheme's page: whether it is the one in use, what it applies to and with which keyboard, then its key mapping
 *  (on-screen and physical). Another scheme can be switched to here; its keys are edited after it is in use. */
export function SchemeDetailPage({ scheme, getContainer, onBack }) {
  const session = useContext(SchemeContext)
  const names = useControlNames(session.family)
  const [prefs, updatePrefs] = useKeypadPrefs(session.family)
  const confirm = useConfirm(true, getContainer)
  const active = session.scheme.id === scheme.id
  const live = active ? session.scheme : scheme
  const triggers = active ? session.triggers : scheme.triggers || engineDefaults(session.family).triggers
  const builtin = isBuiltin(live)
  // A gamepad or keyboard scheme starts with its device list open, as before; the user's own toggle wins afterwards.
  const [deviceOpen, setDeviceOpen] = useState(() => session.family === 'flash' || live.keypad.visible === false)
  // Stay on the page after switching: the same scheme is now editable, instead of sending the player back to the list.
  const use = () => { session.select(live.id) }
  const duplicate = () => {
    if (!active) return
    // A shared scheme is copied into this game, not into another shared one.
    if (!live.game) { if (session.fork()) onBack(); return }
    const result = duplicateScheme(live.id)
    if (!result.ok) { session.keep(result); return }
    if (session.select(result.scheme.id)) onBack()
  }
  const remove = async () => {
    if (!await confirm(removeQuestion(live), '删除')) return
    onBack()
    session.remove(live.id)
  }
  const reset = async () => {
    if (await confirm(`「${live.name}」恢复成默认？${RESET_NOTE}`, '恢复') && session.reset()) updatePrefs(DEFAULT_PLACE)
  }
  return <div className="schemeListPage schemeDetailPage">
    <PageBar align="start" title={live.name} backLabel="返回" onBack={onBack} />
    {session.error && <p className="schemeError" role="alert">{session.error}</p>}
    <p className="schemeStatus"><span>{active ? '正在使用这个方案。' : '还没有在使用这个方案。'}</span><small>{live.game ? '只在本游戏内生效' : '所有同类型游戏共用'}</small></p>
    <DisplaySummary family={session.family} scheme={live} />
    {active ? <>
      {live.game && <Fold className="runtimeSheetSection" title="方案名称和横竖屏" meta="本游戏方案">
        <NameField key={live.id} scheme={live} keep={session.keep} />
        <OrientationField scheme={live} onChange={(orientation) => session.update({ orientation })} />
      </Fold>}
      <section className="runtimeSheetSection">
        <h3>虚拟键盘映射</h3>
        <p className="inputMappingStatus">点一个键，改它发送给游戏的键。</p>
        <ScreenKeysEditor family={session.family} keypad={prefs.style} keys={live.keys} triggers={triggers} defaults={engineDefaults(session.family)}
          onChange={(keys) => session.update({ keys })} getContainer={getContainer} />
      </section>
      <Fold className="runtimeSheetSection" open={deviceOpen} onToggle={setDeviceOpen} title="实体键盘和手柄"
        meta={session.family === 'phone' ? `${KEYBOARD_FAMILIES.phone.actions.length} 个动作` : '正在使用的按键'}>
        <p className="inputMappingStatus">点「+」再按实体键盘、手柄或上面画的键即可添加；设备不在手边时点「手动选」。{session.family === 'flash' && '没有设置的实体键直接输入游戏。'}</p>
        <TriggerEditor runtime={live.runtime} triggers={triggers} names={names} capturing={session.capture?.action} disabled={!active || !session.ready} getContainer={getContainer}
          onCapture={session.startCapture} onRemove={(action, chord) => session.update({ triggers: removeTrigger(triggers, action, chord) })} />
      </Fold>
    </> : <section className="runtimeSheetSection">
      <h3>按键映射</h3>
      <p className="inputMappingStatus">使用这个方案后才能修改它的虚拟键盘和实体键映射。</p>
    </section>}
    <footer className="inputMappingFooter">
      {!builtin && <Button size="small" fill="outline" color="danger" onClick={remove}>删除</Button>}
      {active && <Button size="small" fill="outline" onClick={duplicate}>复制</Button>}
      {active && <Button size="small" fill="outline" onClick={reset}>恢复默认</Button>}
      {!active && <Button size="small" color="primary" onClick={use}>使用这个方案</Button>}
    </footer>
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
