import { useEffect, useState } from 'react'
import { Button, Selector, Switch } from 'antd-mobile'
import { readRumble, RUMBLE_EVENT, rumbleSupport, testRumble, writeRumble } from '../runtime/rumble.js'
import { useConnectedPads, useControlNames } from './scheme-hooks.js'
import { connectedPads, controlName, heldGamepadControls, padName } from './system.js'

const STRENGTHS = [{ label: '弱', value: 0.4 }, { label: '中', value: 0.7 }, { label: '强', value: 1 }]

function useRumble() {
  const [rumble, setRumble] = useState(() => readRumble())
  useEffect(() => {
    const sync = () => setRumble(readRumble())
    window.addEventListener(RUMBLE_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(RUMBLE_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  const [failed, setFailed] = useState(false)
  return [rumble, (patch) => {
    const saved = writeRumble(patch)
    setFailed(Object.keys(patch).some((name) => saved[name] !== patch[name]))
    setRumble(saved)
  }, failed]
}

/** The gamepad controls held down now; re-renders only when they change. */
function useHeldControls(active) {
  const [held, setHeld] = useState('')
  useEffect(() => {
    if (!active) {
      setHeld('')
      return undefined
    }
    let frame = 0
    const poll = () => {
      setHeld(heldGamepadControls(connectedPads()).join(' '))
      frame = requestAnimationFrame(poll)
    }
    poll()
    return () => cancelAnimationFrame(frame)
  }, [active])
  return held ? held.split(' ') : []
}

function SwitchRow({ label, hint, checked, disabled, onChange }) {
  return <div className="runtimeSheetSwitch">
    <span>{label}<small>{hint}</small></span>
    <Switch checked={checked} disabled={disabled} onChange={onChange} aria-label={label} />
  </div>
}

/** 「键盘」 page → 手柄: what is connected and pressed, and how games shake it. */
export function GamepadPanel() {
  const pads = useConnectedPads()
  const names = useControlNames('phone')
  const held = useHeldControls(pads.length > 0)
  const [rumble, update, failed] = useRumble()
  const support = rumbleSupport()
  return <>
    <section className="keyboardSystemSection" aria-label="已连接的手柄">
      <h3>已连接的手柄</h3>
      {pads.length ? <>
        <ul className="padList">{pads.map((pad) => <li key={pad.index}><i className="schemeLamp" aria-hidden="true" />{padName(pad.id)}</li>)}</ul>
        <div className="padReadout">
          {held.length ? held.map((control) => <kbd className="keyCap" key={control}>{controlName(control, names)}</kbd>) : <span>按下手柄上的按键或推动摇杆，这里会显示</span>}
        </div>
      </> : <p className="keyboardSystemNote">还没有检测到手柄。用蓝牙或数据线连接后，按一下手柄上的任意键。</p>}
    </section>
    <section className="keyboardSystemSection" aria-label="震动">
      <h3>震动</h3>
      {failed && <p className="schemeError" role="alert">没有保存成功：设备存储空间不足，或浏览器禁止了本站保存数据。</p>}
      <SwitchRow label="游戏震动" hint="游戏震动时，手柄跟着震" checked={rumble.enabled} onChange={(value) => update({ enabled: value })} />
      <div className="runtimeSheetField">
        <div className="inputMappingStatus">震动强度</div>
        <Selector columns={3} options={STRENGTHS.map((item) => ({ ...item, disabled: !rumble.enabled }))} value={[rumble.strength]} onChange={([value]) => value && update({ strength: value })} />
      </div>
      <SwitchRow label="按键震动" hint="按手柄按键时轻震一下" checked={rumble.keys} disabled={!rumble.enabled} onChange={(value) => update({ keys: value })} />
      <SwitchRow label="手机震动" hint="没有能震动的手柄时，用手机震动" checked={rumble.phone} disabled={!rumble.enabled} onChange={(value) => update({ phone: value })} />
      <Button block fill="outline" disabled={!rumble.enabled} onClick={() => testRumble()}>试一下震动</Button>
      {support.connected && !support.rumble && <p className="keyboardSystemNote">浏览器不能让这个手柄震动。</p>}
    </section>
  </>
}
