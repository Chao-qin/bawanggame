import { useContext, useEffect, useRef, useState } from 'react'
import { Picker, Tabs } from 'antd-mobile'
import { RuntimeSheet } from './RuntimeSheet.jsx'
import { DisplaySettingsFields, KeypadSettingsFields, TouchLayoutFields } from './KeypadSettingsFields.jsx'
import { InputMappingPanel } from './InputMappingPanel.jsx'
import { useKeypadPrefs } from './RuntimeKeypad.jsx'
import { SchemeContext } from './scheme-session.js'
import { ScreenPlaceFields } from './ScreenPlace.jsx'

/** The classic J2ME settings. panel.js still builds them; while this tab is shown it renders into the host
 *  (window.__XIAOCHAO_SETTINGS_HOST__), and closing from inside the panel closes the sheet. */
function EmulatorSettings({ active, ready, onClose, getContainer }) {
  const hostRef = useRef(null)
  const closeRef = useRef(onClose)
  const [picking, setPicking] = useState(null)
  closeRef.current = onClose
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
export function RuntimeSettingsSheet({ visible, tab, onTabChange, onClose, getContainer, family, runtime, emulatorReady, screen, onAdjustScreen }) {
  const [prefs] = useKeypadPrefs(family || 'phone')
  const session = useContext(SchemeContext)
  return <RuntimeSheet visible={visible && !session?.capture} onClose={onClose} title="设置" getContainer={getContainer} forceRender>
    <Tabs className="runtimeSettingsTabs" activeKey={tab} onChange={onTabChange}>
      {family && <Tabs.Tab key="keypad" title="屏幕键盘">
        <KeypadSettingsFields family={family} />
        {family === 'phone' && <section className="runtimeSheetSection">
          <h3>本游戏键位</h3>
          <TouchLayoutFields style={prefs.style} active={visible && tab === 'keypad'} getContainer={getContainer} />
        </section>}
      </Tabs.Tab>}
      {family && <Tabs.Tab key="mapping" title="按键映射">
        {session && <InputMappingPanel runtime={runtime} container={getContainer} active={visible && tab === 'mapping'} onClose={onClose} />}
      </Tabs.Tab>}
      {family && <Tabs.Tab key="display" title="画面">
        <ScreenPlaceFields family={family} screen={screen} onAdjust={onAdjustScreen} getContainer={getContainer} />
        <section className="runtimeSheetSection">
          <h3>方向和缩放</h3>
          <DisplaySettingsFields family={family} runtime={runtime} />
        </section>
      </Tabs.Tab>}
      {runtime === 'j2me' && <Tabs.Tab key="emulator" title="模拟器">
        <EmulatorSettings active={visible && tab === 'emulator'} ready={emulatorReady} onClose={onClose} getContainer={getContainer} />
      </Tabs.Tab>}
    </Tabs>
  </RuntimeSheet>
}
