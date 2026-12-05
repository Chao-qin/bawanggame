import { useMemo, useState } from 'react'
import { Button } from 'antd-mobile'
import { before } from '../names.js'
import { Sheet } from '../components/Sheet.jsx'
import { familyForRuntime } from './system.js'
import { createScheme, defaultScope, listSchemes, runtimeLabel, RUNTIMES, templates } from './schemes.js'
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

/** One scheme in the list: what it is for, whether games use it by default, and the way into its own page. Everything
 *  that can be done with it (copy, set as default, reset, delete) lives on that page, so the list stays a list. */
function SchemeRow({ scheme, onEdit }) {
  const scope = defaultScope(scheme)
  return <li className="schemeRow">
    <button type="button" className="schemeRowMain" onClick={onEdit} aria-label={`编辑方案：${scheme.name}`}>
      <span className="schemeCardBody"><strong>{scheme.name}</strong><SchemeScope scheme={scheme} runtimeName={runtimeLabel(scheme.runtime)} /></span>
      {scope && <span className="schemeBadge"><i className="schemeLamp" aria-hidden="true" />{DEFAULT_LABELS[scope]}</span>}
      <span className="schemeRowChevron" aria-hidden="true">›</span>
    </button>
  </li>
}

/** 「键盘」 page → 按键映射: every scheme there is, by game type. */
export function SchemeManager({ filter, onFilter, error, onOpen, onNew }) {
  const version = useSchemesVersion()
  const schemes = useMemo(() => listSchemes(), [version])
  const of = (runtime) => schemes.filter((scheme) => scheme.runtime === runtime)
  return <div className="schemeManager">
    {error && <p className="schemeError" role="alert">{error}</p>}
    <p className="keyboardSystemNote">一套方案就是一组按键映射。可以按游戏类型、单个游戏、横竖屏各存一套；点开方案可以改名、复制、设为默认或删除，游戏里在「设置 → 按键映射」随时切换。</p>
    <div className="schemeFilter" role="group" aria-label="按游戏类型筛选">
      {[['all', '全部', schemes.length], ...RUNTIMES.map(([id, label]) => [id, label, of(id).length])].map(([id, label, count]) => (
        <button type="button" key={id} aria-pressed={filter === id} onClick={() => onFilter(id)}>{label}<small>{count}</small></button>
      ))}
    </div>
    {RUNTIMES.filter(([id]) => filter === 'all' || filter === id).map(([id, label]) => <section className="schemeGroup" key={id} aria-label={`${label}的方案`}>
      <header><h2>{label}</h2><span className="count">{of(id).length} 套方案</span><Button size="small" fill="outline" onClick={() => onNew(id)} aria-label={`${before('新建', label)}方案`}>＋ 新建</Button></header>
      <ul>
        {of(id).map((scheme) => <SchemeRow key={scheme.id} scheme={scheme} onEdit={() => onOpen(scheme.id)} />)}
      </ul>
    </section>)}
  </div>
}
