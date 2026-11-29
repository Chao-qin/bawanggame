import { useContext } from 'react'
import { Button, Dialog } from 'antd-mobile'
import { useControlNames } from '../keyboard/scheme-hooks.js'
import { isBuiltin, removeTrigger, runtimeLabel } from '../keyboard/schemes.js'
import { NameField, OrientationField } from '../keyboard/SchemeFields.jsx'
import { SchemeScope, TriggerEditor } from '../keyboard/TriggerEditor.jsx'
import { FlashKeysFields } from './KeypadSettingsFields.jsx'
import { SchemeContext } from './scheme-session.js'

/** The 设置 sheet's 按键映射 tab: the keys of the scheme in use and, for Flash, the game key each action sends. */
export function InputMappingPanel({ runtime, game, container }) {
  const session = useContext(SchemeContext)
  const names = useControlNames(session.family)
  const { scheme, triggers, ready } = session
  const builtin = isBuiltin(scheme)
  const remove = async () => {
    if (await Dialog.confirm({ content: `删除方案「${scheme.name}」？`, confirmText: '删除', cancelText: '取消', getContainer: container })) session.remove()
  }
  return <>
    <section className="runtimeSheetSection schemeEditorHead">
      <div className="schemeCardBody">
        <strong>{scheme.name}</strong>
        <SchemeScope scheme={scheme} game={scheme.game} runtimeName={runtimeLabel(runtime)} />
      </div>
      {!scheme.game && <>
        <p className="inputMappingStatus">{builtin ? `所有没有单独方案的 ${runtimeLabel(runtime)} 游戏都用它` : '这个方案不只用于本游戏'}，修改会一起生效。</p>
        <Button size="small" fill="outline" disabled={!ready} onClick={session.fork}>复制一份，只给本游戏用</Button>
      </>}
      {scheme.game && <>
        <NameField key={scheme.id} scheme={scheme} keep={session.keep} />
        <OrientationField scheme={scheme} onChange={(orientation) => session.update({ orientation })} />
      </>}
      {session.error && <p className="schemeError" role="alert">{session.error}</p>}
      {!ready && <p className="inputMappingStatus">游戏启动后可以设置按键。</p>}
    </section>
    <TriggerEditor runtime={runtime} triggers={triggers} names={names} capturing={session.capture?.action} disabled={!ready}
      onCapture={session.startCapture} onRemove={(action, chord) => session.update({ triggers: removeTrigger(triggers, action, chord) })} />
    <footer className="inputMappingFooter">
      <Button size="small" fill="outline" disabled={!scheme.triggers} onClick={() => session.update({ triggers: null })}>恢复默认按键</Button>
      {scheme.game && <Button size="small" fill="outline" color="danger" onClick={remove}>删除方案</Button>}
    </footer>
    {session.family === 'flash' && <section className="runtimeSheetSection">
      <h3>动作发送给游戏的按键</h3>
      <FlashKeysFields game={game} />
    </section>}
  </>
}
