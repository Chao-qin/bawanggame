import { useEffect, useRef, useState } from 'react'
import { Button, Segmented, Selector, Switch } from 'antd-mobile'
import { before } from '../names.js'
import { Fold } from '../components/Fold.jsx'
import { SubPage } from '../components/SubPage.jsx'
import { useConfirm } from '../components/use-confirm.js'
import { keypadOf, keypadStyleGroups } from '../runtime/KeypadSettingsFields.jsx'
import { DEFAULT_PLACE } from '../runtime/keypad-prefs.js'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { ControlPicker } from './KeyPicker.jsx'
import { useControlNames } from './scheme-hooks.js'
import {
  addChord, duplicateScheme, isBuiltin, isDefaultScheme, isSchemeInUse, removeQuestion, removeScheme, removeTrigger, RESET_NOTE, resetScheme, runtimeLabel, saveScheme,
  setDefaultScheme,
} from './schemes.js'
import { useNativeBack } from '../native-back.js'
import { scrollBehavior } from '../motion.js'
import { Field, GameField, NameField, OrientationField, RuntimeField } from './SchemeFields.jsx'
import { ScreenKeysEditor } from './ScreenKeysEditor.jsx'
import { captureChord, familyForRuntime, targetLabel } from './system.js'
import { CaptureHud, SchemeScope, TriggerEditor } from './TriggerEditor.jsx'

const VISIBLE_OPTIONS = [{ label: '跟随设置', value: 'auto' }, { label: '显示', value: 'show' }, { label: '隐藏', value: 'hide' }]

/** Whether games of a type without their own scheme or pick use this one. The built-in one is already that fallback,
 *  so its switch only says whether it is pinned over another scheme that would otherwise be the default. */
function DefaultSwitch({ scheme, checked, keep, builtin = false }) {
  return <div className="runtimeSheetSwitch">
    <span>{before('设为', runtimeLabel(scheme.runtime))}的默认方案<small>{builtin ? '会取消其他默认方案；没有单独方案、也没有手动选过方案的游戏都用它。' : '没有单独方案、也没有手动选过方案的游戏都用它。不打开也可以在游戏里切换到它。'}</small></span>
    <Switch checked={checked} onChange={(on) => keep(setDefaultScheme(scheme.id, on))} aria-label="设为默认方案" />
  </div>
}

/** Which games and screens a scheme of the player's is for. */
function BasicFields({ scheme, update, keep }) {
  const changeRuntime = (runtime) => update({
    runtime, game: null, gameName: '',
    // Another family has other keys and other on-screen keyboards.
    ...(familyForRuntime(runtime) !== familyForRuntime(scheme.runtime) && { triggers: null, keys: {}, keypad: { ...scheme.keypad, style: null } }),
  })
  return <>
    <div className="schemeForm">
      <NameField scheme={scheme} keep={keep} />
      <RuntimeField value={scheme.runtime} onChange={changeRuntime} />
      <GameField runtime={scheme.runtime} game={scheme.game} gameName={scheme.gameName} onChange={update} />
      <OrientationField scheme={scheme} onChange={(orientation) => update({ orientation })} />
    </div>
    {!scheme.game && <DefaultSwitch scheme={scheme} checked={isDefaultScheme(scheme)} keep={keep} />}
  </>
}

/** What a scheme does with the on-screen keypad. */
function KeypadFields({ scheme, following, update }) {
  const family = familyForRuntime(scheme.runtime).id
  const groups = keypadStyleGroups(family)
  return <div className="schemeForm">
    <Field label="显示">
      <Segmented block options={VISIBLE_OPTIONS} value={scheme.keypad.visible == null ? 'auto' : scheme.keypad.visible ? 'show' : 'hide'}
        onChange={(value) => update({ keypad: { ...scheme.keypad, visible: value === 'auto' ? null : value === 'show' } })} />
    </Field>
    <Field label="键盘样式">
      <Selector columns={2} aria-label="键盘样式" value={[scheme.keypad.style || '']}
        options={[{ value: '', label: `跟随设置（${keypadOf(following)?.name}）` }]}
        onChange={(picked) => update({ keypad: { ...scheme.keypad, style: picked[0] || null } })} />
      {groups.map((group) => <div className="keypadStyleSheetGroup" key={group.id}>
        {group.label && <h4>{group.label}</h4>}
        <Selector columns={2} aria-label={group.label || '键盘样式'} value={[scheme.keypad.style || '']}
          options={group.styles.map((id) => ({ value: id, label: keypadOf(id)?.name || id }))}
          onChange={(picked) => update({ keypad: { ...scheme.keypad, style: picked[0] || null } })} />
      </div>)}
    </Field>
  </div>
}

/** One scheme, as a page: what it is for, what each key of the on-screen keyboard sends, and the keys of devices. */
export function SchemePage({ scheme, defaults, error, keep, onBack, onOpen, onRemove }) {
  const family = familyForRuntime(scheme.runtime)
  const names = useControlNames(family.id)
  const [capture, setCapture] = useState(null)
  const running = useRef(null)
  const triggers = scheme.triggers || defaults[family.id].triggers
  const builtin = isBuiltin(scheme)
  const [prefs, updatePrefs] = useKeypadPrefs(family.id)
  // The key of the game a control is being picked for from the list.
  const [choosing, setChoosing] = useState(null)
  const update = (patch) => keep(saveScheme({ ...scheme, ...patch }))
  const preview = useRef(null)

  const cancel = () => {
    running.current?.cancel()
    running.current = null
    setCapture(null)
  }
  useEffect(() => cancel, [scheme.id])
  useNativeBack(Boolean(capture), cancel)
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
    preview.current.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
  }
  const confirm = useConfirm()
  const remove = async () => {
    // The keys answer the question, not the capture.
    cancel()
    if (!await confirm(removeQuestion(scheme), '删除')) return
    onRemove()
    if (keep(removeScheme(scheme.id))) onBack()
  }
  const reset = async () => {
    cancel()
    if (await confirm(`「${scheme.name}」恢复成默认？${RESET_NOTE}`, '恢复') && keep(resetScheme(scheme.id))) updatePrefs(DEFAULT_PLACE)
  }
  const duplicate = () => {
    cancel()
    const result = duplicateScheme(scheme.id)
    if (keep(result)) onOpen(result.scheme.id)
  }
  const defaultNow = isDefaultScheme(scheme)
  const inUse = isSchemeInUse(scheme)
  const orientation = scheme.orientation === 'portrait' ? '竖屏' : scheme.orientation === 'landscape' ? '横屏' : ''
  const usage = builtin
    ? defaultNow ? `${runtimeLabel(scheme.runtime)}默认使用它。` : `没有其他默认方案时，${runtimeLabel(scheme.runtime)}使用它。`
    : scheme.game
      ? inUse ? `只在「${scheme.gameName || scheme.game}」里使用。` : '还没有被使用。在游戏里切换到它。'
      : defaultNow
        ? `${runtimeLabel(scheme.runtime)}${orientation}默认使用这个方案。`
        : inUse ? '有游戏正在使用它。' : '还没有被使用。在游戏里切换它，或用下面的开关设为默认。'
  // A scheme made for a gamepad or a keyboard starts with the screen keyboard hidden: the device list is its main page.
  // The user's own open/close then wins; changing 「显示」 must not fold the list under them.
  const [deviceOpen, setDeviceOpen] = useState(() => family.id === 'flash' || scheme.keypad.visible === false)
  return <SubPage title={scheme.name} scrollKey={scheme.id} onBack={onBack} actions={<>
    <Button className="subPageAction" fill="none" onClick={duplicate}>复制</Button>
    {!builtin && <Button className="subPageAction" fill="none" color="danger" onClick={remove}>删除</Button>}
  </>}>
    <div className="keyboardSystem schemeDetail">
      {error && <p className="schemeError" role="alert">{error}</p>}
      <SchemeScope scheme={scheme} runtimeName={runtimeLabel(scheme.runtime)} />
      <p className="schemeStatus"><span>{usage}</span><small>修改会自动保存</small></p>
      {builtin
        ? <>
          <p className="keyboardSystemNote">内置默认不能删除，可以修改和恢复。</p>
          <DefaultSwitch scheme={scheme} checked={defaultNow} keep={keep} builtin />
        </>
        : <div className="keyboardSystemSection">
          <h3>基本信息</h3>
          <BasicFields scheme={scheme} update={update} keep={keep} />
        </div>}
      <div className="keyboardSystemSection">
        <h3>屏幕键盘</h3>
        <KeypadFields scheme={scheme} following={prefs.style} update={update} />
        <p className="keyboardSystemNote">点一个键，设置它发送给游戏的键。</p>
        <div ref={preview}>
          <ScreenKeysEditor family={family.id} keypad={scheme.keypad.style || prefs.style} keys={scheme.keys} triggers={triggers} defaults={defaults[family.id]}
            capture={{ active: Boolean(capture), press: (control) => running.current?.press(control), release: (control) => running.current?.release(control) }}
            onChange={(keys) => update({ keys })} />
        </div>
      </div>
      <Fold className="keyboardSystemSection" open={deviceOpen} onToggle={setDeviceOpen} title="实体键盘和手柄"
        meta={family.id === 'phone' ? `${family.actions.length} 个动作` : '正在使用的按键'}>
        <p className="keyboardSystemNote">左边是游戏收到的键，右边是按它的方式。点「+」再按实体键盘、手柄或上面画的键，就添加一种；设备不在手边时点「手动选」。一种最多三个键同时按。{family.id === 'flash' && '没有设置的实体键盘按键直接输入游戏。'}</p>
        <TriggerEditor runtime={scheme.runtime} triggers={triggers} names={names} capturing={capture?.action}
          onCapture={start} onRemove={(action, chord) => update({ triggers: removeTrigger(triggers, action, chord) })} />
      </Fold>
      <footer className="schemeActions">
        <Button size="small" fill="outline" onClick={reset}>{builtin ? '恢复内置默认' : '恢复默认按键'}</Button>
        <Button size="small" color="primary" onClick={() => { cancel(); onBack() }}>完成</Button>
      </footer>
    </div>
    {capture && <CaptureHud runtime={scheme.runtime} action={capture.action} controls={capture.controls} names={names} onCancel={cancel} page onChoose={() => {
      setChoosing(capture.action)
      cancel()
    }} />}
    <ControlPicker open={Boolean(choosing)} title={choosing ? `用哪个键按「${targetLabel(family.id, choosing)}」？` : ''} family={family.id} names={names} onClose={() => setChoosing(null)}
      onPick={(control) => {
        keep(addChord(scheme.id, choosing, [control], defaults[family.id]))
        setChoosing(null)
      }} />
  </SubPage>
}
