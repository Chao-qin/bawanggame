import { useEffect, useRef, useState } from 'react'
import { Button, Input } from 'antd-mobile'
import { flashSaveScope, flashSaveStamp, listFlashSaves, removeFlashSaves, restoreFlashSaves, saveFlashSaves } from './flash-saves.js'

/** Emulator-level save slots: a slot is the game's own save area (J2ME record stores and memory card, the MRP virtual
 *  file system, Ruffle's SharedObjects), so it works whether or not the game offers a save menu. A restore restarts the
 *  game, because all three runtimes apply the area at start. `runtime`: j2me, maopao or flash. */
const RUNTIME_SAVES = { j2me: 'Saves', maopao: 'MrpSaves', libretro: '__XIAOCHAO_LIBRETRO_SAVES__' }
const POLL_MS = 200
const POLL_TRIES = 150

const stamp = (at) => flashSaveStamp(at)

/** The classic runtime's saves object, once the runtime has loaded its scripts (and the game). */
function useRuntimeSaves(runtime) {
  const [api, setApi] = useState(null)
  useEffect(() => {
    const name = RUNTIME_SAVES[runtime]
    if (!name) return undefined
    let alive = true
    let tries = 0
    let timer = 0
    const look = () => {
      if (!alive) return
      const found = globalThis[name]
      if (found && typeof found.list === 'function' && typeof found.save === 'function') setApi(found)
      else if (tries++ < POLL_TRIES) timer = setTimeout(look, POLL_MS)
    }
    look()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [runtime])
  return api
}

function restartRuntime() {
  globalThis.dispatchEvent?.(new CustomEvent('xiaochao:runtime-reload'))
}

export function EmulatorSavesPanel({ runtime, game, onClose }) {
  const api = useRuntimeSaves(runtime)
  const flash = runtime === 'flash'
  const gameId = flash ? `flash:${game.file}` : ''
  const flashScope = flash ? flashSaveScope(game) : ''
  const [slots, setSlots] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState('')
  const [armed, setArmed] = useState(null)
  const [notice, setNotice] = useState(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const list = async () => {
    if (flash) return listFlashSaves(gameId)
    if (!api) return null
    return api.list()
  }

  const refresh = () => {
    list().then((rows) => {
      if (!alive.current) return
      setSlots((rows || []).map((slot) => (flash ? slot : { ...slot, size: Number(api?.size?.(slot)) || slot.size || 0 })))
    }).catch((error) => {
      if (alive.current) setSlots([])
      if (alive.current) setNotice({ text: error?.message || '无法读取存档', failed: true })
    })
  }

  useEffect(() => {
    setSlots(null)
    setArmed(null)
    refresh()
    // The runtime's saves object arrives after its scripts; the poll that finds it re-renders this panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime, game.file, api])

  const save = async () => {
    if (busy) return
    setBusy('save')
    setNotice(null)
    try {
      if (flash) await saveFlashSaves(gameId, name, { scope: flashScope })
      else {
        if (!api) throw new Error('游戏还没有启动完成，稍后再试')
        await api.save(String(name || '').trim() || `存档 ${stamp(Date.now())}`)
      }
      setName('')
      setNotice({ text: '已保存当前进度' })
      refresh()
    } catch (error) {
      setNotice({ text: error?.message || '保存失败', failed: true })
    } finally {
      setBusy('')
    }
  }

  const load = async (slot) => {
    if (busy) return
    setBusy(`load:${slot.key}`)
    setNotice(null)
    try {
      if (flash) await restoreFlashSaves(slot.key, { scope: flashScope })
      else {
        if (!api) throw new Error('游戏还没有启动完成，稍后再试')
        await api.restore(slot.key)
      }
      onClose?.()
      setBusy('')
      restartRuntime()
    } catch (error) {
      setNotice({ text: error?.message || '读取失败', failed: true })
      setBusy('')
    }
  }

  const remove = async (slot) => {
    if (busy) return
    if (armed !== slot.key) {
      setArmed(slot.key)
      return
    }
    setBusy(`remove:${slot.key}`)
    setArmed(null)
    try {
      if (flash) await removeFlashSaves(slot.key)
      else {
        if (!api) throw new Error('游戏还没有启动完成，稍后再试')
        await api.remove(slot.key)
      }
      setNotice({ text: '已删除存档' })
      refresh()
    } catch (error) {
      setNotice({ text: error?.message || '删除失败', failed: true })
    } finally {
      setBusy('')
    }
  }

  const supported = flash || Boolean(RUNTIME_SAVES[runtime])
  const ready = supported && (flash || Boolean(api))
  if (!supported) return <p className="emulatorSavesNote">这个游戏类型没有模拟器存档。</p>
  return <div className="emulatorSaves">
    <section className="runtimeSheetSection">
      <h3>保存当前进度</h3>
      <p className="emulatorSavesNote">存档记录模拟器里的游戏数据（存档记录、虚拟文件系统、Flash 本地存档或经典主机即时存档）；经典主机的即时存档和手动槽会立即读回，电池存档会重新启动游戏并载入。</p>
      <p className="emulatorSavesNote">存档槽保存在本机，卸载或清除站点数据会一起清空；重装前请先用游戏库的「备份」保留游戏本体。</p>
      <div className="emulatorSaveNew">
        <Input className="field" value={name} onChange={setName} placeholder={`存档 ${stamp(Date.now())}`} maxLength={40} clearable />
        <Button color="primary" disabled={!ready || Boolean(busy)} loading={busy === 'save'} onClick={save}>保存</Button>
      </div>
      {notice && <p className={notice.failed ? 'emulatorSavesNotice failed' : 'emulatorSavesNotice'} role="status">{notice.text}</p>}
    </section>
    <section className="runtimeSheetSection">
      <h3>存档列表</h3>
      {slots === null ? <p className="emulatorSavesNote">读取中…</p> : slots.length === 0 ? <p className="emulatorSavesNote">还没有存档。先玩一会儿，再点上面的「保存」。</p> : slots.map((slot) => (
        <div className="emulatorSaveRow" key={slot.key}>
          <div className="emulatorSaveInfo">
            <strong>{slot.name}</strong>
            <small>{stamp(slot.at)}{slot.auto ? ' · 自动备份' : ''}{slot.size ? ` · ${Math.max(1, Math.round(slot.size / 1024))} KB` : ''}</small>
          </div>
          <div className="emulatorSaveActions">
            <Button size="small" disabled={Boolean(busy) || !ready} loading={busy === `load:${slot.key}`} onClick={() => load(slot)}>读取</Button>
            <Button size="small" fill="outline" color={armed === slot.key ? 'danger' : 'default'} disabled={Boolean(busy)} loading={busy === `remove:${slot.key}`} onClick={() => remove(slot)}>{armed === slot.key ? '确认删除' : '删除'}</Button>
          </div>
        </div>
      ))}
    </section>
  </div>
}
