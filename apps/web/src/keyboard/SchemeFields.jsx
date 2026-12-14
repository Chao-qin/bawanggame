import { useEffect, useRef, useState } from 'react'
import { Segmented } from 'antd-mobile'
import { fetchRecent } from '../cloud.js'
import { fetchServerGames } from '../games.js'
import { FLASH_GAMES, matchesBundledFlash } from '../flash-games.js'
import { before } from '../names.js'
import { list as listLocalFlash } from '../localFlash.js'
import { PickerSelect } from '../components/PickerSelect.jsx'
import { getScheme, runtimeLabel, RUNTIMES, saveScheme, schemeGame } from './schemes.js'
import './schemes.css'

const ORIENTATION_OPTIONS = [{ label: '不限', value: 'any' }, { label: '竖屏', value: 'portrait' }, { label: '横屏', value: 'landscape' }]

export function Field({ label, hint, children }) {
  return <div className="schemeField"><span>{label}</span>{children}{hint && <small>{hint}</small>}</div>
}

/** The scheme's name, saved when the field is left: by focus, or with the page it is on (the phone's back key). */
export function NameField({ scheme, keep }) {
  const [name, setName] = useState(scheme.name)
  useEffect(() => setName(scheme.name), [scheme.id, scheme.name])
  const latest = useRef(null)
  latest.current = () => {
    const current = getScheme(scheme.id)
    if (current && name.trim() && name.trim() !== current.name) return keep(saveScheme({ ...current, name }))
    return false
  }
  useEffect(() => () => { latest.current() }, [])
  return <Field label="名称">
    <input className="schemeInput" aria-label="方案名称" value={name} maxLength={30} onChange={(event) => setName(event.target.value)}
      onBlur={() => { if (!latest.current()) setName(scheme.name) }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
  </Field>
}

export function OrientationField({ scheme, onChange }) {
  return <Field label="横竖屏">
    <Segmented block options={ORIENTATION_OPTIONS} value={scheme.orientation || 'any'} onChange={(value) => onChange(value === 'any' ? null : value)} />
  </Field>
}

/** The games of a type a scheme can be for: played or installed here, and the ones the site offers. */
function useOwnGames(runtime) {
  const [games, setGames] = useState([])
  useEffect(() => {
    let alive = true
    const sources = [
      fetchRecent(100).then((recent) => recent.filter((game) => game.kind === runtime && game.file)),
      runtime === 'j2me' ? Promise.resolve(window.LocalJars?.list?.()).then((jars) => (jars || []).map((jar) => ({ file: jar.file, name: jar.name, local: true }))) : [],
      runtime === 'flash' ? listLocalFlash().then(({ records }) => records.map((record) => ({ file: record.id, name: record.name, local: true, sourceUrl: record.sourceUrl, dedupeKey: record.dedupeKey, sha256: record.sha256 }))) : [],
      runtime === 'flash' ? FLASH_GAMES : fetchServerGames(runtime),
    ]
    // Each as it arrives: a list that hangs or fails does not hold back the others.
    const lists = sources.map(() => [])
    setGames([])
    sources.forEach((source, index) => Promise.resolve(source).then((list) => {
      if (!alive) return
      lists[index] = list
      // A store copy of a bundled game replaces the 内置 entry here too, so the same game is not offered twice.
      const combined = lists.flatMap((items, position) => (runtime === 'flash' && position === 3
        ? items.filter((game) => !(lists[2] || []).some((local) => matchesBundledFlash(game, local)))
        : items))
      setGames([...new Map(combined.map((game) => [schemeGame(game), { id: schemeGame(game), name: game.name || game.file }])).values()])
    }).catch(() => {}))
    return () => { alive = false }
  }, [runtime])
  return games
}

export function RuntimeField({ value, onChange }) {
  return <Field label="游戏类型">
    <Segmented block options={RUNTIMES.map(([id, label]) => ({ value: id, label }))} value={value} onChange={onChange} />
  </Field>
}

/** Which game a scheme is for: every game of its type, or one of them. `onChange({ game, gameName })`. */
export function GameField({ runtime, game, gameName, onChange }) {
  const games = useOwnGames(runtime)
  const options = !game || games.some((item) => item.id === game) ? games : [{ id: game, name: gameName }, ...games]
  const choices = [{ value: '', label: before('所有', runtimeLabel(runtime)) }, ...options.map((item) => ({ value: item.id, label: item.name }))]
  return <Field label="游戏" hint={options.length ? '' : '还没有可选的游戏。要为某个游戏单独设置，也可以进入游戏后在「设置 → 按键映射 → 当前按键方案」里创建。'}>
    <PickerSelect value={game || ''} options={choices} title="游戏" aria-label="游戏" disabled={!options.length}
      onChange={(value) => onChange({ game: value || null, gameName: options.find((item) => item.id === value)?.name || '' })} />
  </Field>
}
