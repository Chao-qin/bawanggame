import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog, Segmented } from 'antd-mobile'
import { LeftOutline } from 'antd-mobile-icons'
import { fetchRecent } from '../cloud.js'
import { FlashKeysFields, keypadOf } from '../runtime/KeypadSettingsFields.jsx'
import { FLASH_KEYS_DEFAULT_GAME } from '../runtime/flash-keys.js'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { getLayout } from './layouts.js'
import { useControlNames, useSchemesVersion } from './scheme-hooks.js'
import {
  addTrigger, builtinId, createScheme, duplicateScheme, isBuiltin, listSchemes, removeScheme, removeTrigger, resetScheme,
  runtimeLabel, RUNTIMES, saveScheme, schemeGame, templates,
} from './schemes.js'
import { captureChord, familyForRuntime, KEYBOARD_FAMILIES, previewAction } from './system.js'
import { CaptureHud, SchemeScope, TemplateTiles, TriggerEditor } from './TriggerEditor.jsx'

const RUNTIME_OPTIONS = RUNTIMES.map(([value, label]) => ({ value, label }))
const ORIENTATION_OPTIONS = [{ label: '不限', value: 'any' }, { label: '竖屏', value: 'portrait' }, { label: '横屏', value: 'landscape' }]
const VISIBLE_OPTIONS = [{ label: '跟随设置', value: 'auto' }, { label: '显示', value: 'show' }, { label: '隐藏', value: 'hide' }]

/** The games of a type this player has played or installed here: { id, name }, as schemes name them. */
function useOwnGames(runtime) {
  const [games, setGames] = useState([])
  useEffect(() => {
    let alive = true
    const installed = runtime === 'j2me' ? Promise.resolve(window.LocalJars?.list?.()).catch(() => []) : []
    Promise.all([fetchRecent(100), installed]).then(([recent, jars]) => {
      if (!alive) return
      const all = [
        ...recent.filter((game) => game.kind === runtime && game.file),
        ...(jars || []).map((jar) => ({ file: jar.file, name: jar.name, local: true })),
      ]
      setGames([...new Map(all.map((game) => [schemeGame(game), { id: schemeGame(game), name: game.name || game.file }])).values()])
    })
    return () => { alive = false }
  }, [runtime])
  return games
}

function Field({ label, hint, children }) {
  return <div className="schemeField"><span>{label}</span>{children}{hint && <small>{hint}</small>}</div>
}

/** Which games and screens a scheme is for, and what it does with the on-screen keypad. */
function ScopeForm({ scheme, update }) {
  const games = useOwnGames(scheme.runtime)
  const builtin = isBuiltin(scheme)
  const [name, setName] = useState(scheme.name)
  useEffect(() => setName(scheme.name), [scheme.id, scheme.name])
  const styles = KEYPAD_FAMILIES[familyForRuntime(scheme.runtime).id].styles
  const options = !scheme.game || games.some((game) => game.id === scheme.game) ? games : [{ id: scheme.game, name: scheme.gameName }, ...games]
  const changeRuntime = (runtime) => update({
    runtime, game: null, gameName: '',
    // Another family has other keys and other on-screen keyboards.
    ...(familyForRuntime(runtime) !== familyForRuntime(scheme.runtime) && { triggers: null, keypad: { ...scheme.keypad, style: null } }),
  })
  return <div className="schemeForm">
    {!builtin && <>
      <Field label="名称">
        <input className="schemeInput" aria-label="方案名称" value={name} maxLength={30} onChange={(event) => setName(event.target.value)}
          onBlur={() => { if (name.trim() && name !== scheme.name) update({ name }); else setName(scheme.name) }}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
      </Field>
      <Field label="游戏类型">
        <select className="schemeInput" aria-label="游戏类型" value={scheme.runtime} onChange={(event) => changeRuntime(event.target.value)}>
          {RUNTIMES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Field>
      <Field label="游戏" hint={options.length ? '' : '还没有玩过的游戏。要为某个游戏单独设置，进入游戏后点顶栏的「按键方案」，在游戏中创建。'}>
        <select className="schemeInput" aria-label="游戏" value={scheme.game || ''} disabled={!options.length}
          onChange={(event) => update({ game: event.target.value || null, gameName: options.find((game) => game.id === event.target.value)?.name || '' })}>
          <option value="">所有 {runtimeLabel(scheme.runtime)} 游戏</option>
          {options.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
        </select>
      </Field>
      <Field label="横竖屏">
        <Segmented block options={ORIENTATION_OPTIONS} value={scheme.orientation || 'any'} onChange={(value) => update({ orientation: value === 'any' ? null : value })} />
      </Field>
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
  // A finished capture adds to the scheme as it is then, not as it was when the capture began.
  const latest = useRef(null)
  latest.current = { triggers, update }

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
        latest.current.update({ triggers: addTrigger(latest.current.triggers, action, chord) })
      },
    })
  }
  const previewDown = (unit) => {
    const action = previewAction(family.id, unit)
    if (!action) return
    if (running.current) running.current.press(`screen:${action}`)
    else start(action)
  }
  const previewUp = (unit) => running.current?.release(`screen:${previewAction(family.id, unit)}`)
  const remove = async () => {
    if (!await Dialog.confirm({ content: `删除方案「${scheme.name}」？`, confirmText: '删除', cancelText: '取消' })) return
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
      <div className={`keyboardSystemPreview keyboardSystemPreview-${family.id}`}>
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
      <ScopeForm scheme={scheme} update={update} />
      {!builtin && !scheme.game && <p className="keyboardSystemNote">没有指定游戏：这个类型的游戏会自动使用它，指定了游戏的方案优先。进入游戏后可以随时切换。</p>}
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
    {capture && <CaptureHud runtime={scheme.runtime} action={capture.action} controls={capture.controls} names={names} onCancel={cancel} />}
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
