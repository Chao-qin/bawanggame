import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Segmented, Switch } from 'antd-mobile'
import { SubPage } from '../components/SubPage.jsx'
import { FlashKeysFields, keypadOf } from '../runtime/KeypadSettingsFields.jsx'
import { FLASH_KEYS_DEFAULT_GAME } from '../runtime/flash-keys.js'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { getLayout } from './layouts.js'
import { useControlNames } from './scheme-hooks.js'
import {
  addChord, duplicateScheme, isBuiltin, isDefaultScheme, removeScheme, removeTrigger, resetScheme, runtimeLabel, saveScheme,
  setDefaultScheme,
} from './schemes.js'
import { useNativeBack } from '../native-back.js'
import { Field, GameField, NameField, OrientationField, RuntimeField } from './SchemeFields.jsx'
import { captureChord, familyForRuntime, KEYBOARD_FAMILIES, previewAction } from './system.js'
import { CaptureHud, SchemeScope, TriggerEditor } from './TriggerEditor.jsx'

const VISIBLE_OPTIONS = [{ label: '跟随设置', value: 'auto' }, { label: '显示', value: 'show' }, { label: '隐藏', value: 'hide' }]

/** Asks before something that cannot be undone; the app host's back key answers no. */
export function useConfirm() {
  const [asking, setAsking] = useState(false)
  useNativeBack(asking, () => {
    setAsking(false)
    Dialog.clear()
  })
  useEffect(() => () => Dialog.clear(), [])
  return async (content, confirmText) => {
    setAsking(true)
    const confirmed = await Dialog.confirm({ content, confirmText, cancelText: '取消' })
    setAsking(false)
    return confirmed
  }
}

/** Which games and screens a scheme of the player's is for. */
function BasicFields({ scheme, update, keep }) {
  const changeRuntime = (runtime) => update({
    runtime, game: null, gameName: '',
    // Another family has other keys and other on-screen keyboards.
    ...(familyForRuntime(runtime) !== familyForRuntime(scheme.runtime) && { triggers: null, keypad: { ...scheme.keypad, style: null } }),
  })
  return <>
    <div className="schemeForm">
      <NameField scheme={scheme} keep={keep} />
      <RuntimeField value={scheme.runtime} onChange={changeRuntime} />
      <GameField runtime={scheme.runtime} game={scheme.game} gameName={scheme.gameName} onChange={update} />
      <OrientationField scheme={scheme} onChange={(orientation) => update({ orientation })} />
    </div>
    {!scheme.game && <div className="runtimeSheetSwitch">
      <span>设为{runtimeLabel(scheme.runtime)}的默认方案<small>没有单独方案、也没有手动选过方案的游戏都用它。不打开也可以在游戏里切换到它。</small></span>
      <Switch checked={isDefaultScheme(scheme)} onChange={(on) => keep(setDefaultScheme(scheme.id, on))} aria-label="设为默认方案" />
    </div>}
  </>
}

/** What a scheme does with the on-screen keypad. */
function KeypadFields({ scheme, update }) {
  const { styles } = KEYPAD_FAMILIES[familyForRuntime(scheme.runtime).id]
  return <div className="schemeForm">
    <Field label="显示">
      <Segmented block options={VISIBLE_OPTIONS} value={scheme.keypad.visible == null ? 'auto' : scheme.keypad.visible ? 'show' : 'hide'}
        onChange={(value) => update({ keypad: { ...scheme.keypad, visible: value === 'auto' ? null : value === 'show' } })} />
    </Field>
    <Field label="键盘样式">
      <select className="schemeInput" aria-label="键盘样式" value={scheme.keypad.style || ''} onChange={(event) => update({ keypad: { ...scheme.keypad, style: event.target.value || null } })}>
        <option value="">跟随设置</option>
        {styles.map((id) => <option key={id} value={id}>{keypadOf(id)?.name || id}</option>)}
      </select>
    </Field>
  </div>
}

/** One scheme, as a page: what it is for, its keys (on the drawn keyboard or in the table) and the on-screen keypad. */
export function SchemePage({ scheme, defaults, error, keep, onBack, onOpen }) {
  const family = familyForRuntime(scheme.runtime)
  const names = useControlNames(family.id)
  const [capture, setCapture] = useState(null)
  const running = useRef(null)
  const triggers = scheme.triggers || defaults[family.id].triggers
  const builtin = isBuiltin(scheme)
  const update = (patch) => keep(saveScheme({ ...scheme, ...patch }))
  const preview = useRef(null)

  const cancel = () => {
    running.current?.cancel()
    running.current = null
    setCapture(null)
  }
  useEffect(() => cancel, [scheme.id])
  const start = (action) => {
    cancel()
    setCapture({ action, controls: [] })
    running.current = captureChord({
      family: family.id,
      onChange: (controls) => setCapture({ action, controls }),
      onDone: (chord) => {
        running.current = null
        setCapture(null)
        keep(addChord(scheme.id, action, chord, defaults[family.id]))
      },
    })
    // A row further down would leave the drawn keys, which can be captured too, off the screen.
    preview.current.scrollIntoView({ block: 'center' })
  }
  const previewDown = (unit) => {
    const action = previewAction(family.id, unit)
    if (!action) return
    if (running.current) running.current.press(`screen:${action}`)
    else start(action)
  }
  const previewUp = (unit) => running.current?.release(`screen:${previewAction(family.id, unit)}`)
  const confirm = useConfirm()
  const remove = async () => {
    if (await confirm(`删除方案「${scheme.name}」？`, '删除') && keep(removeScheme(scheme.id))) onBack()
  }
  const reset = async () => {
    if (await confirm(`「${scheme.name}」的按键恢复成默认？现在的按键会丢失。`, '恢复')) keep(resetScheme(scheme.id))
  }
  const duplicate = () => {
    const result = duplicateScheme(scheme.id)
    if (keep(result)) onOpen(result.scheme.id)
  }
  return <SubPage title={scheme.name} scrollKey={scheme.id} onBack={onBack} actions={<>
    <Button className="subPageAction" fill="none" onClick={duplicate}>复制</Button>
    {!builtin && <Button className="subPageAction" fill="none" color="danger" onClick={remove}>删除</Button>}
  </>}>
    <div className="keyboardSystem schemeDetail">
      {error && <p className="schemeError" role="alert">{error}</p>}
      <SchemeScope scheme={scheme} runtimeName={runtimeLabel(scheme.runtime)} />
      {builtin
        ? <p className="keyboardSystemNote">没有其他方案可用时，{runtimeLabel(scheme.runtime)}使用内置默认。它不能删除，可以修改和恢复。</p>
        : <div className="keyboardSystemSection">
          <h3>基本信息</h3>
          <BasicFields scheme={scheme} update={update} keep={keep} />
        </div>}
      <div className="keyboardSystemSection">
        <h3>按键</h3>
        <p className="keyboardSystemNote">点键盘上的键或下面的「+」，再按实体键盘、手柄或屏幕上的键，就添加一种按法；点「×」移除。一种按法最多三个键同时按。</p>
        <div ref={preview} className={`keyboardSystemPreview keyboardSystemPreview-${family.id}`}>
          <KeyboardCanvas layout={getLayout(KEYBOARD_FAMILIES[family.id].preview)} accessibleLabel={`${family.name}：点按一个键为它添加按键`}
            onKeyDown={previewDown} onKeyUp={previewUp} />
        </div>
        <TriggerEditor runtime={scheme.runtime} triggers={triggers} names={names} capturing={capture?.action}
          onCapture={start} onRemove={(action, chord) => update({ triggers: removeTrigger(triggers, action, chord) })} />
        {family.id === 'flash' && <p className="keyboardSystemNote">没有设置的实体键盘按键会直接输入游戏。</p>}
        <footer className="schemeActions"><Button size="small" fill="outline" onClick={reset}>{builtin ? '恢复内置默认' : '恢复默认按键'}</Button></footer>
      </div>
      <div className="keyboardSystemSection">
        <h3>屏幕键盘</h3>
        <KeypadFields scheme={scheme} update={update} />
      </div>
      {family.id === 'flash' && <div className="keyboardSystemSection">
        <h3>动作发送给游戏的按键</h3>
        <FlashKeysFields game={scheme.game ? scheme.game.replace(/^local:/, '') : FLASH_KEYS_DEFAULT_GAME} />
      </div>}
    </div>
    {capture && <CaptureHud runtime={scheme.runtime} action={capture.action} controls={capture.controls} names={names} onCancel={cancel} page />}
  </SubPage>
}
