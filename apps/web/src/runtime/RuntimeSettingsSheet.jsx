import { useEffect, useRef } from 'react'
import { Tabs } from 'antd-mobile'
import { RuntimeSheet } from './RuntimeSheet.jsx'
import { DisplaySettingsFields, KeypadSettingsFields, TouchLayoutFields } from './KeypadSettingsFields.jsx'
import { InputMappingPanel } from './InputMappingPanel.jsx'
import { useKeypadPrefs } from './RuntimeKeypad.jsx'

/** The classic J2ME settings. panel.js still builds them; while this tab is shown it renders into the host
 *  (window.__XIAOCHAO_SETTINGS_HOST__), and closing from inside the panel closes the sheet. */
function EmulatorSettings({ active, ready, onClose }) {
  const hostRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const api = window.__XIAOCHAO_SETTINGS_HOST__
    const host = hostRef.current
    if (!active || !ready || !host || !api) return undefined
    api.attach(host, () => closeRef.current?.())
    return () => api.detach()
  }, [active, ready])
  if (!ready) return <p className="inputMappingStatus">游戏启动后可以打开模拟器设置。</p>
  return <div ref={hostRef} className="gameSettingsHost" />
}

/** The player's one 设置 sheet: screen keyboard, key mapping, display and, for J2ME, the emulator's own settings. */
export function RuntimeSettingsSheet({ visible, tab, onTabChange, onClose, getContainer, family, runtime, game, emulatorReady }) {
  const [prefs] = useKeypadPrefs(family || 'phone')
  return <RuntimeSheet visible={visible} onClose={onClose} title="设置" getContainer={getContainer} forceRender>
    <Tabs className="runtimeSettingsTabs" activeKey={tab} onChange={onTabChange}>
      {family && <Tabs.Tab key="keypad" title="键盘">
        <KeypadSettingsFields family={family} />
        {family === 'phone' && <section className="runtimeSheetSection">
          <h3>本游戏键位</h3>
          <TouchLayoutFields style={prefs.style} active={visible && tab === 'keypad'} />
        </section>}
      </Tabs.Tab>}
      {family && <Tabs.Tab key="mapping" title="按键映射">
        <InputMappingPanel active={visible && tab === 'mapping'} family={family} game={game} />
      </Tabs.Tab>}
      {family && <Tabs.Tab key="display" title="画面">
        <DisplaySettingsFields family={family} runtime={runtime} />
      </Tabs.Tab>}
      {runtime === 'j2me' && <Tabs.Tab key="emulator" title="模拟器">
        <EmulatorSettings active={visible && tab === 'emulator'} ready={emulatorReady} onClose={onClose} />
      </Tabs.Tab>}
    </Tabs>
  </RuntimeSheet>
}
