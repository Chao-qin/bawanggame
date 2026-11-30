import { useContext } from 'react'
import { Button } from 'antd-mobile'
import { useConfirm } from '../components/use-confirm.js'
import { engineDefaults, useControlNames } from '../keyboard/scheme-hooks.js'
import { isBuiltin, removeQuestion, removeTrigger, RESET_NOTE, runtimeLabel } from '../keyboard/schemes.js'
import { NameField, OrientationField } from '../keyboard/SchemeFields.jsx'
import { ScreenKeysEditor } from '../keyboard/ScreenKeysEditor.jsx'
import { SchemeScope, TriggerEditor } from '../keyboard/TriggerEditor.jsx'
import { before } from '../names.js'
import { useKeypadPrefs, useTouchLayout } from './RuntimeKeypad.jsx'
import { DEFAULT_PLACE } from './keypad-prefs.js'
import { SchemeContext } from './scheme-session.js'

/** The 设置 sheet's 按键映射 tab: what each key of the on-screen keyboard sends, and the keys of devices, in the scheme in use. */
export function InputMappingPanel({ runtime, container }) {
  const session = useContext(SchemeContext)
  const names = useControlNames(session.family)
  const [prefs, updatePrefs] = useKeypadPrefs(session.family)
  const touch = useTouchLayout()
  const confirm = useConfirm(true, container)
  const { scheme, triggers, ready } = session
  const builtin = isBuiltin(scheme)
  const remove = async () => { if (await confirm(removeQuestion(scheme), '删除')) session.remove(scheme.id) }
  const reset = async () => { if (await confirm(`「${scheme.name}」恢复成默认？${RESET_NOTE}`, '恢复') && session.reset()) updatePrefs(DEFAULT_PLACE) }
  return <>
    {session.error && <p className="schemeError" role="alert">{session.error}</p>}
    <section className="runtimeSheetSection schemeEditorHead">
      <div className="schemeCardBody">
        <strong>{scheme.name}</strong>
        <SchemeScope scheme={scheme} game={scheme.game} runtimeName={runtimeLabel(runtime)} />
      </div>
      {!scheme.game && <>
        <p className="inputMappingStatus">{builtin ? `${before('没有单独方案的', runtimeLabel(runtime))}都用它` : '这个方案不只用于本游戏'}，修改会一起生效。</p>
        <Button size="small" fill="outline" disabled={!ready} onClick={session.fork}>复制一份，只给本游戏用</Button>
      </>}
      {scheme.game && <>
        <NameField key={scheme.id} scheme={scheme} keep={session.keep} />
        <OrientationField scheme={scheme} onChange={(orientation) => session.update({ orientation })} />
      </>}
      {!ready && <p className="inputMappingStatus">游戏启动后可以设置按键。</p>}
    </section>
    {ready && <section className="runtimeSheetSection">
      <h3>屏幕键盘</h3>
      <p className="inputMappingStatus">点一个键，设置它发送给游戏的键。</p>
      <ScreenKeysEditor family={session.family} keypad={prefs.style} keys={scheme.keys} triggers={triggers} defaults={engineDefaults(session.family)}
        touch={touch} onChange={(keys) => session.update({ keys })} getContainer={container} />
    </section>}
    <section className="runtimeSheetSection">
      <h3>实体键盘和手柄</h3>
      <p className="inputMappingStatus">左边是游戏收到的键，右边是按它的方式。{session.family === 'flash' && '没有设置的实体键盘按键直接输入游戏。'}</p>
      <TriggerEditor runtime={runtime} triggers={triggers} names={names} capturing={session.capture?.action} disabled={!ready} getContainer={container}
        onCapture={session.startCapture} onRemove={(action, chord) => session.update({ triggers: removeTrigger(triggers, action, chord) })} />
    </section>
    <footer className="inputMappingFooter">
      <Button size="small" fill="outline" onClick={reset}>恢复默认按键</Button>
      {!builtin && <Button size="small" fill="outline" color="danger" onClick={remove}>删除方案</Button>}
    </footer>
  </>
}
