import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog, Segmented, Switch } from 'antd-mobile'
import { LeftOutline } from 'antd-mobile-icons'
import { fetchRecent } from '../cloud.js'
import { fetchServerGames, FLASH_GAMES } from '../games.js'
import { list as listLocalFlash } from '../localFlash.js'
import { FlashKeysFields, keypadOf } from '../runtime/KeypadSettingsFields.jsx'
import { FLASH_KEYS_DEFAULT_GAME } from '../runtime/flash-keys.js'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { getLayout } from './layouts.js'
import { useControlNames, useSchemesVersion } from './scheme-hooks.js'
import {
  addChord, builtinId, createScheme, duplicateScheme, isBuiltin, isDefaultScheme, listSchemes, removeScheme, removeTrigger,
  resetScheme, runtimeLabel, RUNTIMES, saveScheme, schemeGame, setDefaultScheme, templates,
} from './schemes.js'
import { useNativeBack } from '../native-back.js'
import { Field, NameField, OrientationField } from './SchemeFields.jsx'
import { captureChord, familyForRuntime, KEYBOARD_FAMILIES, previewAction } from './system.js'
import { CaptureHud, SchemeScope, TemplateTiles, TriggerEditor } from './TriggerEditor.jsx'

const RUNTIME_OPTIONS = RUNTIMES.map(([value, label]) => ({ value, label }))
const VISIBLE_OPTIONS = [{ label: '跟随设置', value: 'auto' }, { label: '显示', value: 'show' }, { label: '隐藏', value: 'hide' }]

/** The games of a type a scheme can be for: played or installed here, and the ones the site offers. */
function useOwnGames(runtime) {
  const [games, setGames] = useState([])
  useEffect(() => {
    let alive = true
    const sources = [
      fetchRecent(100).then((recent) => recent.filter((game) => game.kind === runtime && game.file)),
      runtime === 'j2me' ? Promise.resolve(window.LocalJars?.list?.()).then((jars) => (jars || []).map((jar) => ({ file: jar.file, name: jar.name, local: true }))) : [],
      runtime === 'flash' ? listLocalFlash().then(({ records }) => records.map((record) => ({ file: record.id, name: record.name, local: true }))) : [],
      runtime === 'flash' ? FLASH_GAMES : fetchServerGames(runtime),
    ]
    // Each as it arrives: a list that hangs or fails does not hold back the others.
    const lists = sources.map(() => [])
    setGames([])
    sources.forEach((source, index) => Promise.resolve(source).then((list) => {
      if (!alive) return
      lists[index] = list
      setGames([...new Map(lists.flat().map((game) => [schemeGame(game), { id: schemeGame(game), name: game.name || game.file }])).values()])
    }).catch(() => {}))
    return () => { alive = false }
  }, [runtime])
  return games
}

/** Which games and screens a scheme is for, and what it does with the on-screen keypad. */
function ScopeForm({ scheme, update, keep }) {
  const games = useOwnGames(scheme.runtime)
  const builtin = isBuiltin(scheme)
  const styles = KEYPAD_FAMILIES[familyForRuntime(scheme.runtime).id].styles
  const options = !scheme.game || games.some((game) => game.id === scheme.game) ? games : [{ id: scheme.game, name: scheme.gameName }, ...games]
  const changeRuntime = (runtime) => update({
    runtime, game: null, gameName: '',
    // Another family has other keys and other on-screen keyboards.
    ...(familyForRuntime(runtime) !== familyForRuntime(scheme.runtime) && { triggers: null, keypad: { ...scheme.keypad, style: null } }),
  })
  return <div className="schemeForm">
    {!builtin && <>
      <NameField scheme={scheme} keep={keep} />
      <Field label="游戏类型">
        <select className="schemeInput" aria-label="游戏类型" value={scheme.runtime} onChange={(event) => changeRuntime(event.target.value)}>
          {RUNTIMES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Field>
      <Field label="游戏" hint={options.length ? '' : '还没有可选的游戏。要为某个游戏单独设置，进入游戏后点顶栏的「按键方案」，在游戏中创建。'}>
        <select className="schemeInput" aria-label="游戏" value={scheme.game || ''} disabled={!options.length}
          onChange={(event) => update({ game: event.target.value || null, gameName: options.find((game) => game.id === event.target.value)?.name || '' })}>
          <option value="">所有 {runtimeLabel(scheme.runtime)} 游戏</option>
          {options.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
        </select>
      </Field>
      <OrientationField scheme={scheme} onChange={(orientation) => update({ orientation })} />
    </>}
    <Field label="屏幕键盘">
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

/** One scheme: its keys (on the drawn keyboard or in the table), its scope, and what can be done with it. */
function SchemeDetail({ scheme, defaults, keep, onBack, onOpen }) {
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
  const [asking, setAsking] = useState(false)
  useNativeBack(asking, () => {
    setAsking(false)
    Dialog.clear()
  })
  const remove = async () => {
    setAsking(true)
    const confirmed = await Dialog.confirm({ content: `删除方案「${scheme.name}」？`, confirmText: '删除', cancelText: '取消' })
    setAsking(false)
    if (!confirmed) return
    if (keep(removeScheme(scheme.id))) onBack()
  }
  return <section className="schemeDetail" aria-label={`方案：${scheme.name}`}>
    <header className="schemeDetailHead">
      <Button className="schemeBack" fill="none" onClick={onBack} aria-label="返回方案列表"><LeftOutline aria-hidden="true" /></Button>
      <div className="schemeCardBody"><strong>{scheme.name}</strong><SchemeScope scheme={scheme} runtimeName={runtimeLabel(scheme.runtime)} /></div>
    </header>
    <div className="keyboardSystemSection">
      <h3>按键</h3>
      <p className="keyboardSystemNote">每个键可以有多个按法，每个按法可以是最多三个键的组合。点键盘上的键或「+」开始，再按下实体键盘、手柄或下面屏幕键盘上的键。</p>
      <div ref={preview} className={`keyboardSystemPreview keyboardSystemPreview-${family.id}`}>
        <KeyboardCanvas layout={getLayout(KEYBOARD_FAMILIES[family.id].preview)} accessibleLabel={`${family.name}：点按一个键为它添加按键`}
          onKeyDown={previewDown} onKeyUp={previewUp} />
      </div>
      <TriggerEditor runtime={scheme.runtime} triggers={triggers} names={names} capturing={capture?.action}
        onCapture={start} onRemove={(action, chord) => update({ triggers: removeTrigger(triggers, action, chord) })} />
      {family.id === 'flash' && <p className="keyboardSystemNote">没有设置的实体键盘按键会直接输入 Flash 游戏。</p>}
    </div>
    <div className="keyboardSystemSection">
      <h3>{builtin ? '屏幕键盘' : '适用范围'}</h3>
      {builtin && <p className="keyboardSystemNote">没有其他方案可用时，{runtimeLabel(scheme.runtime)} 游戏使用内置默认。</p>}
      <ScopeForm scheme={scheme} update={update} keep={keep} />
      {!builtin && !scheme.game && <div className="runtimeSheetSwitch">
        <span>设为 {runtimeLabel(scheme.runtime)} 的默认方案<small>没有单独方案、也没有手动选过方案的游戏都用它。不打开也可以在游戏里切换到它。</small></span>
        <Switch checked={isDefaultScheme(scheme)} onChange={(on) => keep(setDefaultScheme(scheme.id, on))} aria-label="设为默认方案" />
      </div>}
      <footer className="schemeActions">
        <Button size="small" fill="outline" onClick={() => { const result = duplicateScheme(scheme.id); if (keep(result)) onOpen(result.scheme.id) }}>复制</Button>
        <Button size="small" fill="outline" onClick={() => keep(resetScheme(scheme.id))}>{builtin ? '恢复内置默认' : '恢复默认按键'}</Button>
        {!builtin && <Button size="small" fill="outline" color="danger" onClick={remove}>删除</Button>}
      </footer>
    </div>
    {family.id === 'flash' && <div className="keyboardSystemSection">
      <h3>动作发送给游戏的按键</h3>
      <FlashKeysFields game={scheme.game ? scheme.game.replace(/^local:/, '') : FLASH_KEYS_DEFAULT_GAME} />
    </div>}
    {capture && <CaptureHud runtime={scheme.runtime} action={capture.action} controls={capture.controls} names={names} onCancel={cancel} page />}
  </section>
}

/** 「键盘」 page → 按键方案: every scheme by game type, and the open one. On a phone the list and the scheme take turns
 *  (`open` / `onOpen` belong to the page, whose back button closes the scheme first). */
export function SchemeManager({ defaults, open, onOpen }) {
  const version = useSchemesVersion()
  const schemes = useMemo(() => listSchemes(), [version])
  const [runtime, setRuntime] = useState('j2me')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const opened = schemes.find((scheme) => scheme.id === open)
  // A scheme moved to another game type takes the list along.
  useEffect(() => { if (opened) setRuntime(opened.runtime) }, [opened?.runtime])
  const shown = opened || schemes.find((scheme) => scheme.id === builtinId(runtime))
  const keep = (result) => {
    setError(result.error)
    return result.ok
  }
  const create = (templateId) => {
    const result = createScheme({ runtime, game: null, gameName: '', orientation: null }, templateId, defaults[familyForRuntime(runtime).id])
    if (!keep(result)) return
    setCreating(false)
    onOpen(result.scheme.id)
  }
  return <div className="schemeManager" data-open={Boolean(opened)}>
    {error && <p className="schemeError" role="alert">{error}</p>}
    <div className="schemeList">
      <Segmented block options={RUNTIME_OPTIONS} value={runtime} onChange={(value) => { setRuntime(value); onOpen(null) }} />
      <ul aria-label={`${runtimeLabel(runtime)} 的方案`}>
        {schemes.filter((scheme) => scheme.runtime === runtime).map((scheme) => <li key={scheme.id}>
          <button type="button" className="schemeCard" aria-current={scheme.id === shown.id || undefined} data-active={scheme.id === shown.id || undefined} onClick={() => onOpen(scheme.id)}>
            <span className="schemeCardBody"><strong>{scheme.name}</strong><SchemeScope scheme={scheme} runtimeName={runtimeLabel(scheme.runtime)} /></span>
          </button>
        </li>)}
      </ul>
      <Button block fill="outline" aria-expanded={creating} onClick={() => setCreating(!creating)}>新建 {runtimeLabel(runtime)} 方案</Button>
      {creating && <TemplateTiles templates={templates(runtime, defaults[familyForRuntime(runtime).id])} onPick={create} />}
    </div>
    <SchemeDetail key={shown.id} scheme={shown} defaults={defaults} keep={keep} onBack={() => onOpen(null)} onOpen={onOpen} />
  </div>
}
