import { useContext, useEffect, useRef, useState } from 'react'
import { Picker, Tabs } from 'antd-mobile'
import { useNativeBack } from '../native-back.js'
import { RuntimeSheet } from './RuntimeSheet.jsx'
import { DisplaySettingsFields } from './KeypadSettingsFields.jsx'
import { InputMappingPanel } from './InputMappingPanel.jsx'
import { SchemeContext } from './scheme-session.js'
import { ScreenPlaceFields } from './ScreenPlace.jsx'
import { EmulatorSavesPanel } from './EmulatorSavesPanel.jsx'

/** The classic J2ME settings. panel.js still builds them; while this tab is shown it renders into the host
 *  (window.__XIAOCHAO_SETTINGS_HOST__), and closing from inside the panel closes the sheet. */
function EmulatorSettings({ active, ready, onClose, getContainer }) {
  const hostRef = useRef(null)
  const closeRef = useRef(onClose)
  const [picking, setPicking] = useState(null)
  closeRef.current = onClose
  useNativeBack(active && Boolean(picking), () => setPicking(null), { escape: true })
  useEffect(() => {
    if (!active) return undefined
    // panel.js is the simulator's own vanilla settings panel; this hands its dropdowns to antd-mobile.
    window.__XIAOCHAO_PICK__ = (request) => setPicking(request)
    return () => {
      delete window.__XIAOCHAO_PICK__
      setPicking(null)
    }
  }, [active])
  useEffect(() => {
    const api = window.__XIAOCHAO_SETTINGS_HOST__
    const host = hostRef.current
    if (!active || !ready || !host || !api) return undefined
    api.attach(host, () => closeRef.current?.())
    return () => api.detach()
  }, [active, ready])
  if (!ready) return <p className="inputMappingStatus">游戏启动后可以打开模拟器设置。</p>
  return <>
    <div ref={hostRef} className="gameSettingsHost" />
    <Picker
      visible={Boolean(picking)}
      columns={[picking?.options || []]}
      value={picking ? [picking.value] : []}
      title={picking?.title}
      getContainer={getContainer}
      onClose={() => setPicking(null)}
      onConfirm={(picked) => {
        const request = picking
        setPicking(null)
        request?.onPick?.(picked[0])
      }}
    />
  </>
}

/** The player's one 设置 sheet: screen keyboard, key mapping, display and, for J2ME, the emulator's own settings. It
 *  steps aside while a key capture runs, so the keys on the screen can be pressed. `screen`: the game's 画面方案
 *  (useScreenPlace); `onAdjustScreen` closes the sheet for 「调整画面」. */
export function RuntimeSettingsSheet({ visible, tab, onTabChange, onClose, getContainer, family, runtime, game, emulatorReady, screen, onAdjustScreen }) {
  const session = useContext(SchemeContext)
  // A tab remembered from another game type (the emulator tab of a Java game, opened now over Flash) is not in this
  // sheet; without a fallback the sheet would open with no active tab and no content.
  const available = [family && 'mapping', family && runtime !== 'libretro' && 'display', runtime === 'j2me' && 'emulator', game && 'saves'].filter(Boolean)
  const active = available.includes(tab) ? tab : available[0]
  return <RuntimeSheet visible={visible && !session?.capture} onClose={onClose} title="设置" getContainer={getContainer} forceRender>
    <Tabs className="runtimeSettingsTabs" activeKey={active} onChange={onTabChange}>
      {family && <Tabs.Tab key="mapping" title="操作方案">
        {session && <InputMappingPanel container={getContainer} active={visible && active === 'mapping'} />}
      </Tabs.Tab>}
      {family && runtime !== 'libretro' && <Tabs.Tab key="display" title="画面">
        <ScreenPlaceFields family={family} screen={screen} onAdjust={onAdjustScreen} getContainer={getContainer} />
        <section className="runtimeSheetSection">
          <h3>方向和缩放</h3>
          <DisplaySettingsFields family={family} runtime={runtime} />
        </section>
      </Tabs.Tab>}
      {runtime === 'j2me' && <Tabs.Tab key="emulator" title="模拟器">
        <EmulatorSettings active={visible && active === 'emulator'} ready={emulatorReady} onClose={onClose} getContainer={getContainer} />
      </Tabs.Tab>}
      {game && <Tabs.Tab key="saves" title="存档">
        <EmulatorSavesPanel runtime={runtime} game={game} onClose={onClose} />
      </Tabs.Tab>}
    </Tabs>
  </RuntimeSheet>
}
