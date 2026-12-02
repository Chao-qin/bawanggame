import { useMemo, useState } from 'react'
import { Button, Toast } from 'antd-mobile'
import { before } from '../names.js'
import { Sheet } from '../components/Sheet.jsx'
import { useConfirm } from '../components/use-confirm.js'
import { DEFAULT_PLACE, writeKeypadPrefs } from '../runtime/keypad-prefs.js'
import { familyForRuntime } from './system.js'
import { createScheme, defaultScope, duplicateScheme, isBuiltin, listSchemes, removeQuestion, removeScheme, RESET_NOTE, resetScheme, runtimeLabel, RUNTIMES, setDefaultScheme, templates } from './schemes.js'
import { Field, GameField, OrientationField, RuntimeField } from './SchemeFields.jsx'
import { useSchemesVersion } from './scheme-hooks.js'
import { SchemeScope, TemplateTiles } from './TriggerEditor.jsx'

const DEFAULT_LABELS = { both: '默认使用', portrait: '竖屏默认', landscape: '横屏默认' }

/** 「新建方案」: what it is for and what it starts from. Starts from `runtime`, the group it was opened from. */
export function NewSchemeSheet({ runtime, defaults, onClose, onCreated }) {
  return <Sheet open={Boolean(runtime)} label="新建方案" onClose={onClose}>
    {runtime && <NewSchemeForm runtime={runtime} defaults={defaults} onClose={onClose} onCreated={onCreated} />}
  </Sheet>
}

function NewSchemeForm({ runtime, defaults, onClose, onCreated }) {
  const [draft, setDraft] = useState({ runtime, game: null, gameName: '', orientation: null, name: '' })
  const [error, setError] = useState('')
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }))
  const familyDefaults = defaults[familyForRuntime(draft.runtime).id]
  const create = (template) => {
    const { name, ...scope } = draft
    const result = createScheme(scope, template, familyDefaults, { name })
    if (result.ok) onCreated(result.scheme)
    else setError(result.error)
  }
  return <div className="keyboardSystem newScheme">
    <header className="sheetHead"><strong>新建方案</strong><Button size="small" fill="none" onClick={onClose}>关闭</Button></header>
    {error && <p className="schemeError" role="alert">{error}</p>}
    <div className="schemeForm">
      <RuntimeField value={draft.runtime} onChange={(value) => set({ runtime: value, game: null, gameName: '' })} />
      <GameField runtime={draft.runtime} game={draft.game} gameName={draft.gameName} onChange={set} />
      <OrientationField scheme={draft} onChange={(orientation) => set({ orientation })} />
      <Field label="名称"><input className="schemeInput" aria-label="方案名称" placeholder="可不填，自动取名" maxLength={30} value={draft.name} onChange={(event) => set({ name: event.target.value })} /></Field>
    </div>
    <Field label="选一个模板，立即创建">
      <TemplateTiles templates={templates(draft.runtime, familyDefaults)} onPick={create} />
    </Field>
  </div>
}

/** One scheme in the list: what it is for, whether games use it by default, and everything that can be done with it. */
function SchemeRow({ scheme, isNew, onEdit, onDuplicate, onDefault, onRemove, onReset }) {
  const scope = defaultScope(scheme)
  const builtin = isBuiltin(scheme)
  // Stays focusable: a disabled button drops the focus of whoever just pressed it.
  const isDefault = scope === 'both' || Boolean(scheme.orientation && scope)
  return <li className="schemeRow" data-new={isNew || undefined}>
    <button type="button" className="schemeRowMain" onClick={onEdit} aria-label={`编辑方案：${scheme.name}`}>
      <span className="schemeCardBody"><strong>{scheme.name}</strong><SchemeScope scheme={scheme} runtimeName={runtimeLabel(scheme.runtime)} /></span>
      {scope && <span className="schemeBadge"><i className="schemeLamp" aria-hidden="true" />{DEFAULT_LABELS[scope]}</span>}
    </button>
    <div className="schemeRowActions" role="group" aria-label={`方案「${scheme.name}」的操作`}>
      <Button size="small" fill="none" onClick={onEdit}>编辑</Button>
      <Button size="small" fill="none" onClick={onDuplicate}>复制</Button>
      {!scheme.game && <Button size="small" fill="none" onClick={() => { if (!isDefault) onDefault() }} aria-disabled={isDefault || undefined}>设为默认</Button>}
      {builtin ? <Button size="small" fill="none" onClick={onReset}>重置</Button> : <Button size="small" fill="none" color="danger" onClick={onRemove}>删除</Button>}
    </div>
  </li>
}

/** 「键盘」 page → 按键方案: every scheme there is, by game type. */
export function SchemeManager({ active, filter, onFilter, error, keep, onOpen, onNew }) {
  const version = useSchemesVersion()
  const schemes = useMemo(() => listSchemes(), [version])
  const [copied, setCopied] = useState(null)
  const confirm = useConfirm(active)
  const of = (runtime) => schemes.filter((scheme) => scheme.runtime === runtime)
  const said = (result, content) => { if (keep(result)) Toast.show({ content }) }
  const duplicate = (scheme) => {
    const result = duplicateScheme(scheme.id)
    if (keep(result)) setCopied(result.scheme.id)
    if (result.ok) Toast.show({ content: `已复制为「${result.scheme.name}」` })
  }
  const remove = async (scheme) => {
    if (await confirm(removeQuestion(scheme), '删除')) said(removeScheme(scheme.id), '已删除')
  }
  const reset = async (scheme) => {
    if (await confirm(`${runtimeLabel(scheme.runtime)}的内置方案恢复成默认？${RESET_NOTE}`, '恢复')) {
      const result = resetScheme(scheme.id)
      if (result.ok) writeKeypadPrefs(DEFAULT_PLACE, { family: familyForRuntime(scheme.runtime).id })
      said(result, '已恢复默认')
    }
  }
  return <div className="schemeManager">
    {error && <p className="schemeError" role="alert">{error}</p>}
    <p className="keyboardSystemNote">一套方案就是一组按键设置。可以按游戏类型、单个游戏、横竖屏各存一套，游戏里在「设置 → 按键映射」随时切换。</p>
    <div className="schemeFilter" role="group" aria-label="按游戏类型筛选">
      {[['all', '全部', schemes.length], ...RUNTIMES.map(([id, label]) => [id, label, of(id).length])].map(([id, label, count]) => (
        <button type="button" key={id} aria-pressed={filter === id} onClick={() => onFilter(id)}>{label}<small>{count}</small></button>
      ))}
    </div>
    {RUNTIMES.filter(([id]) => filter === 'all' || filter === id).map(([id, label]) => <section className="schemeGroup" key={id} aria-label={`${label}的方案`}>
      <header><h2>{label}</h2><span className="count">{of(id).length} 套方案</span><Button size="small" fill="outline" onClick={() => onNew(id)} aria-label={`${before('新建', label)}方案`}>＋ 新建</Button></header>
      <ul>
        {of(id).map((scheme) => <SchemeRow key={scheme.id} scheme={scheme} isNew={scheme.id === copied} onEdit={() => onOpen(scheme.id)} onDuplicate={() => duplicate(scheme)}
          onDefault={() => said(setDefaultScheme(scheme.id, true), `${label}默认使用「${scheme.name}」`)} onRemove={() => remove(scheme)} onReset={() => reset(scheme)} />)}
      </ul>
    </section>)}
  </div>
}
