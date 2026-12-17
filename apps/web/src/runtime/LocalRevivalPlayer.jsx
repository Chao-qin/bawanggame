import { useEffect, useRef, useState } from 'react'
import { RuntimeFailure, RuntimeLoading } from './RuntimeStatus.jsx'
import './local-revival.css'
import { reportError } from '../error-reporting.js'

const API = '/dasong/v1/command'
const noop = () => {}

async function command(token, command, payload = {}) {
  const response = await fetch(API, {
    method: 'POST',
    headers: {'content-type': 'application/json', ...(token ? {authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify({command, payload}),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`)
  return body.data
}

export function LocalRevivalPlayer({ onExit, onCleanupReady, covered }) {
  const [state, setState] = useState({loading: true, error: '', token: '', world: null, character: null, message: '正在进入本地世界…'})
  const [moving, setMoving] = useState(false)
  const movingRef = useRef(false)
  const stoppedRef = useRef(false)
  const keyCleanupRef = useRef(noop)

  useEffect(() => {
    stoppedRef.current = false
    const cleanup = () => {
      if (stoppedRef.current) return
      stoppedRef.current = true
      keyCleanupRef.current()
    }
    onCleanupReady?.(cleanup)
    return cleanup
  }, [onCleanupReady])

  useEffect(() => {
    let alive = true
    const suffix = Math.random().toString(36).slice(2, 8)
    const name = `local_${suffix}`
    ;(async () => {
      try {
        await command('', 'register', {name, password: 'local-revival'})
        const login = await command('', 'login', {name, password: 'local-revival'})
        const token = login.token
        const created = await command(token, 'characters.create', {name: '小侠'},)
        const character = await command(token, 'characters.select', {id: created.id})
        const world = await command(token, 'world.get')
        if (alive && !stoppedRef.current) setState({loading: false, error: '', token, world, character, message: '方向键移动角色'})
      } catch (error) {
        if (alive && !stoppedRef.current) reportError(error, { kind: 'runtime', context: 'local-revival:startup' })
        if (alive && !stoppedRef.current) setState((current) => ({...current, loading: false, error: error.message || String(error), message: '本地服务未启动'}))
      }
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const onKey = (event) => {
      const directions = {ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]}
      const direction = directions[event.key]
      if (covered || event.defaultPrevented || event.isComposing || event.target.closest?.('input, textarea, select') || !direction || !state.token || !state.character) return
      event.preventDefault()
      move(direction[0], direction[1])
    }
    window.addEventListener('keydown', onKey)
    const cleanup = () => window.removeEventListener('keydown', onKey)
    keyCleanupRef.current = cleanup
    return () => {
      cleanup()
      if (keyCleanupRef.current === cleanup) keyCleanupRef.current = noop
    }
  }, [state.token, state.character, covered])

  async function move(dx, dy) {
    if (stoppedRef.current || movingRef.current || covered) return
    movingRef.current = true
    setMoving(true)
    try {
      const result = await command(state.token, 'world.move', {dx, dy})
      const world = await command(state.token, 'world.get')
      if (!stoppedRef.current) setState((current) => ({...current, world, character: {...current.character, x: result.x, y: result.y}, message: `已移动到 (${result.x}, ${result.y})`}))
    } catch (error) {
      if (!stoppedRef.current) reportError(error, { kind: 'runtime', context: 'local-revival:network' })
      if (!stoppedRef.current) setState((current) => ({...current, message: error.message || String(error)}))
    } finally {
      movingRef.current = false
      if (!stoppedRef.current) setMoving(false)
    }
  }

  if (state.loading) return <RuntimeLoading label="正在创建本地角色…" />
  if (state.error) return <RuntimeFailure message={state.error + '。请确认本地复活服务已启动。'} onLeave={onExit} />

  const { world, character } = state
  if (!world || !character) return null
  const npcs = world.npcs || []
  const controls = [['上', 0, -1], ['左', -1, 0], ['下', 0, 1], ['右', 1, 0]]
  return <div className="revivalStage">
    <div className="revivalLayout">
      <section className="revivalMapSection" aria-label="地图">
        <div className="revivalMap" aria-hidden="true" style={{ '--revival-columns': world.map.width }}>
          {Array.from({ length: world.map.width * world.map.height }, (_, index) => {
            const x = index % world.map.width
            const y = Math.floor(index / world.map.width)
            const blocked = world.map.blocked.some((cell) => cell.x === x && cell.y === y)
            const npc = npcs.some((item) => item.x === x && item.y === y)
            const player = character.x === x && character.y === y
            return <span key={index} data-terrain={blocked ? 'wall' : player ? 'player' : npc ? 'npc' : 'path'}>
              {blocked ? '×' : player ? '侠' : npc ? '人' : ''}
            </span>
          })}
        </div>
        <div className="revivalControls" role="group" aria-label="移动角色">
          {controls.map(([label, dx, dy]) => <button key={label} type="button" aria-label={'向' + label + '移动'}
            aria-disabled={moving} onClick={() => move(dx, dy)}>{label}</button>)}
        </div>
        <p className="revivalMessage" role="status">{state.message}</p>
      </section>
      <aside className="revivalCharacter">
        <h2>{character.name || '小侠'}</h2>
        <dl>
          <div><dt>坐标</dt><dd>{character.x}, {character.y}</dd></div>
          <div><dt>等级</dt><dd>{character.level ?? 1}</dd></div>
          <div><dt>生命</dt><dd>{character.hp ?? 100} / {character.max_hp ?? 100}</dd></div>
          <div><dt>经验</dt><dd>{character.exp ?? character.experience ?? 0}</dd></div>
          <div><dt>金币</dt><dd>{character.gold ?? 0}</dd></div>
        </dl>
        {npcs.length > 0 && <p>附近 · {npcs.map((npc) => npc.name).join('、')}</p>}
      </aside>
    </div>
  </div>
}
