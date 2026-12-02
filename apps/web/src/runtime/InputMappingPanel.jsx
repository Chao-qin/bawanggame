import { useContext, useEffect, useState } from 'react'
import { Button } from 'antd-mobile'
import { RightOutline } from 'antd-mobile-icons'
import { useConfirm } from '../components/use-confirm.js'
import { engineDefaults, useConnectedPads, useControlNames } from '../keyboard/scheme-hooks.js'
import { RESET_NOTE, removeTrigger, runtimeLabel } from '../keyboard/schemes.js'
import { ScreenKeysEditor } from '../keyboard/ScreenKeysEditor.jsx'
import { SchemeScope, TriggerEditor } from '../keyboard/TriggerEditor.jsx'
import { padName } from '../keyboard/system.js'
import { before } from '../names.js'
import { useNativeBack } from '../native-back.js'
import { useKeypadPrefs, useTouchLayout } from './RuntimeKeypad.jsx'
import { DEFAULT_PLACE } from './keypad-prefs.js'
import { readRumble, rumbleSupport, testRumble } from './rumble.js'
import { SchemeContext } from './scheme-session.js'
import { SchemeListPage } from './SchemePanel.jsx'

/**
 * The 设置 sheet's 按键映射 tab. Its first page: the scheme in use, as the way to the scheme page (switch, new, rename,
 * delete), then what each key of the on-screen keyboard sends and the keys of devices. `active`: the tab is shown; it
 * opens on the first page again.
 */
export function InputMappingPanel({ runtime, container, active }) {
  const session = useContext(SchemeContext)
  const [page, setPage] = useState('keys')
  useEffect(() => { if (!active) setPage('keys') }, [active])
  // The back key leaves the scheme page for the first page, not the whole sheet.
  useNativeBack(page === 'schemes', () => setPage('keys'), { escape: true })
  if (page === 'schemes') return <SchemeListPage getContainer={container} onBack={() => setPage('keys')} />
  return <KeysPage runtime={runtime} container={container} session={session} onSchemes={() => setPage('schemes')} />
}

function KeysPage({ runtime, container, session, onSchemes }) {
  const names = useControlNames(session.family)
  const [prefs, updatePrefs] = useKeypadPrefs(session.family)
  const touch = useTouchLayout()
  const pads = useConnectedPads()
  const support = rumbleSupport()
  const rumbleOn = readRumble().enabled
  const confirm = useConfirm(true, container)
  const { scheme, triggers, ready } = session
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
    {!scheme.game && <p className="inputMappingStatus">{before('所有', runtimeLabel(runtime))}共用这套方案，下面的修改会一起生效。</p>}
    {!ready && <p className="inputMappingStatus">游戏启动后可以设置按键。</p>}
    {ready && <section className="runtimeSheetSection">
      <h3>屏幕按键</h3>
      <p className="inputMappingStatus">点一个键，改它发送的键。</p>
      <ScreenKeysEditor family={session.family} keypad={prefs.style} keys={scheme.keys} triggers={triggers} defaults={engineDefaults(session.family)}
        touch={touch} onChange={(keys) => session.update({ keys })} getContainer={container} />
    </section>}
    <section className="runtimeSheetSection">
      <h3>实体键盘和手柄</h3>
      <div className="schemePanelRow">
        <span>手柄<small>{pads.length ? pads.map((pad) => padName(pad.id)).join('、') : '未连接。连接后按一下手柄上的任意键'}</small></span>
        <Button size="small" fill="outline" disabled={!support.rumble || !rumbleOn} onClick={() => testRumble()}>{pads.length && !support.rumble ? '不支持震动' : pads.length && !rumbleOn ? '震动已关闭' : '试一下震动'}</Button>
      </div>
      <p className="inputMappingStatus">点 + 后按下实体键或手柄键即可添加。{session.family === 'flash' && '没设置的键盘按键直接输入游戏。'}</p>
      <TriggerEditor runtime={runtime} triggers={triggers} names={names} capturing={session.capture?.action} disabled={!ready} getContainer={container}
        onCapture={session.startCapture} onRemove={(action, chord) => session.update({ triggers: removeTrigger(triggers, action, chord) })} />
    </section>
    <footer className="inputMappingFooter">
      <Button size="small" fill="outline" onClick={reset}>恢复默认按键</Button>
    </footer>
  </>
}
