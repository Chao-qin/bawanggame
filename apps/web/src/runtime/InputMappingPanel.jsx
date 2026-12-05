import { useContext, useEffect, useState } from 'react'
import { Button } from 'antd-mobile'
import { RightOutline } from 'antd-mobile-icons'
import { useConfirm } from '../components/use-confirm.js'
import { engineDefaults, useConnectedPads, useControlNames } from '../keyboard/scheme-hooks.js'
import { RESET_NOTE, removeTrigger, runtimeLabel } from '../keyboard/schemes.js'
import { ScreenKeysEditor } from '../keyboard/ScreenKeysEditor.jsx'
import { SchemeScope, TriggerEditor } from '../keyboard/TriggerEditor.jsx'
import { KEYBOARD_FAMILIES, padName } from '../keyboard/system.js'
import { before } from '../names.js'
import { useNativeBack } from '../native-back.js'
import { useKeypadPrefs, useTouchLayout } from './RuntimeKeypad.jsx'
import { DEFAULT_PLACE } from './keypad-prefs.js'
import { readRumble, rumbleSupport, testRumble } from './rumble.js'
import { SchemeContext } from './scheme-session.js'
import { SchemeListPage } from './SchemePanel.jsx'

/**
 * The 设置 sheet's 按键映射 tab. Its first page follows the lobby's scheme page: the scheme in use and whether it is
 * used by everyone or this game, what each key of the on-screen keyboard sends, then the device keys in a fold, and a
 * 完成 action. `active`: the tab is shown; it opens on the first page again. `onClose`: closes the sheet from 完成.
 */
export function InputMappingPanel({ runtime, container, active, onClose }) {
  const session = useContext(SchemeContext)
  const [page, setPage] = useState('keys')
  useEffect(() => { if (!active) setPage('keys') }, [active])
  // While another tab is active this tab's content may still be mounted; never leave its scheme page (which hides the
  // sheet header/tabs through CSS) there for a frame.
  const shownPage = active ? page : 'keys'
  // The back key leaves the scheme page for the first page, not the whole sheet.
  useNativeBack(shownPage === 'schemes', () => setPage('keys'), { escape: true })
  // The scheme page is a page of its own: while it is shown the sheet header and tab bar are hidden (runtime-sheet.css),
  // so its 返回 / 按键方案 header is the only one, not a second header inside the mapping tab.
  if (shownPage === 'schemes') return <SchemeListPage getContainer={container} onBack={() => setPage('keys')} />
  return <KeysPage runtime={runtime} container={container} session={session} onSchemes={() => setPage('schemes')} onClose={onClose} />
}

function KeysPage({ runtime, container, session, onSchemes, onClose }) {
  const names = useControlNames(session.family)
  const [prefs, updatePrefs] = useKeypadPrefs(session.family)
  const touch = useTouchLayout()
  const pads = useConnectedPads()
  const support = rumbleSupport()
  const rumbleOn = readRumble().enabled
  const confirm = useConfirm(true, container)
  const { scheme, triggers, ready } = session
  const [deviceOpen, setDeviceOpen] = useState(() => session.family === 'flash' || scheme.keypad.visible === false)
  const reset = async () => { if (await confirm(`「${scheme.name}」恢复成默认？${RESET_NOTE}`, '恢复') && session.reset()) updatePrefs(DEFAULT_PLACE) }
  return <>
    {session.error && <p className="schemeError" role="alert">{session.error}</p>}
    <button type="button" className="schemeEntry" onClick={onSchemes} aria-label={`当前按键方案：${scheme.name}，切换或管理方案`}>
      <span className="schemeEntryLabel">当前按键方案</span>
      <span className="schemeCardBody">
        <strong>{scheme.name}</strong>
        <SchemeScope scheme={scheme} game={session.game} runtimeName={runtimeLabel(runtime)} />
      </span>
      <span className="schemeEntryAction">切换 / 管理<RightOutline aria-hidden="true" /></span>
    </button>
    <p className="schemeStatus">
      <span>{scheme.game ? `只在「${scheme.gameName || session.game}」里使用。` : `${before('所有', runtimeLabel(runtime))}共用这套方案，下面的修改会一起生效。`}</span>
      <small>修改会自动保存</small>
    </p>
    {!ready && <p className="inputMappingStatus">游戏启动后可以设置按键。</p>}
    {ready && <section className="runtimeSheetSection">
      <h3>屏幕键盘</h3>
      <p className="inputMappingStatus">点一个键，改它发送的键。</p>
      <ScreenKeysEditor family={session.family} keypad={prefs.style} keys={scheme.keys} triggers={triggers} defaults={engineDefaults(session.family)}
        touch={touch} onChange={(keys) => session.update({ keys })} getContainer={container} />
    </section>}
    <details className="runtimeSheetSection schemeFold" open={deviceOpen} onToggle={(event) => setDeviceOpen(event.currentTarget.open)}>
      <summary>
        <h3>实体键盘和手柄</h3>
        <small>{session.family === 'phone' ? `${KEYBOARD_FAMILIES.phone.actions.length} 个动作` : '正在使用的按键'}</small>
      </summary>
      <div className="schemePanelRow">
        <span>手柄<small>{pads.length ? pads.map((pad) => padName(pad.id)).join('、') : '未连接。连接后按一下手柄上的任意键'}</small></span>
        <Button size="small" fill="outline" disabled={!support.rumble || !rumbleOn} onClick={() => testRumble()}>{pads.length && !support.rumble ? '不支持震动' : pads.length && !rumbleOn ? '震动已关闭' : '试一下震动'}</Button>
      </div>
      <p className="inputMappingStatus">点 + 后按下实体键或手柄键即可添加。{session.family === 'flash' && '没设置的键盘按键直接输入游戏。'}</p>
      <TriggerEditor runtime={runtime} triggers={triggers} names={names} capturing={session.capture?.action} disabled={!ready} getContainer={container}
        onCapture={session.startCapture} onRemove={(action, chord) => session.update({ triggers: removeTrigger(triggers, action, chord) })} />
    </details>
    <footer className="inputMappingFooter">
      <Button size="small" fill="outline" onClick={reset}>恢复默认按键</Button>
      {onClose && <Button size="small" color="primary" onClick={onClose}>完成</Button>}
    </footer>
  </>
}
