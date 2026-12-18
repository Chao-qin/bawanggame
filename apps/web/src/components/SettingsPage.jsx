import { Toast } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { readAnalytics, writeAnalytics } from '../privacy.js'
import { DENSITIES, MOTIONS, readDensity, readMotion, writeDensity, writeMotion } from '../preferences.js'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { THEMES, useGlass, useTheme } from '../theme.js'
import { ListRow } from './ListRow.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import { useConfirm } from './use-confirm.js'
import './settings-page.css'

const FITS = [{ id: 'contain', label: '完整画面' }, { id: 'width', label: '填满宽度' }, { id: 'height', label: '填满高度' }]

const bytesText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/** One setting: what it is on the left, the choices on the right. Phones stack them. */
function SettingRow({ title, hint, label, children }) {
  return <div className="settingsRow">
    <div className="settingsRowText"><b>{title}</b>{hint && <small>{hint}</small>}</div>
    <div className="settingsChoice" role="group" aria-label={label || title}>{children}</div>
  </div>
}

function Choice({ checked, disabled = false, onClick, children }) {
  return <button type="button" aria-pressed={checked} className={checked ? 'isOn' : ''}
    disabled={disabled} onClick={onClick}>{children}</button>
}

/** L1 设置: theme/material, layout, the default phone keypad and local data. */
export function SettingsPage({ onOpenSaves, onOpenProfile, onOpenBackup, onOpenPrivacy, onOpenAbout }) {
  const confirm = useConfirm(true)
  const [theme, setTheme] = useTheme()
  const [glass, setGlass] = useGlass()
  const [keypad, setKeypad] = useKeypadPrefs('phone')
  const [storage, setStorage] = useState(null)
  const [density, setDensity] = useState(readDensity)
  const [motion, setMotion] = useState(readMotion)
  const [analytics, setAnalytics] = useState(readAnalytics)
  const lockedMaterial = theme === 'contrast'
  useEffect(() => {
    navigator.storage?.estimate?.().then(setStorage).catch(() => {})
  }, [])

  return <div className="settingsPage">
    <section className="settingsGroup">
      <header className="settingsGroupHead">
        <Text as="h2" size="heading">外观</Text>
        <Text size="meta" tone="muted">颜色主题和表面材质分开设置：换主题不会关掉毛玻璃。</Text>
      </header>
      <SettingRow title="颜色主题" hint="跟随系统，或固定一套配色" label="颜色主题">
        {THEMES.map(({ id, label }) => <Choice key={id} checked={theme === id} onClick={() => setTheme(id)}>{label}</Choice>)}
      </SettingRow>
      <SettingRow title="表面材质" hint={lockedMaterial ? '高对比主题固定为纯色表面' : '毛玻璃更通透，纯色表面更省电'} label="表面材质">
        <Choice checked={glass && !lockedMaterial} disabled={lockedMaterial} onClick={() => { if (!lockedMaterial) setGlass(true) }}>毛玻璃</Choice>
        <Choice checked={!glass || lockedMaterial} disabled={lockedMaterial} onClick={() => { if (!lockedMaterial) setGlass(false) }}>纯色</Choice>
      </SettingRow>
    </section>

    <section className="settingsGroup">
      <header className="settingsGroupHead">
        <Text as="h2" size="heading">布局与动效</Text>
        <Text size="meta" tone="muted">密度影响列表间距；动效跟随系统或减少。</Text>
      </header>
      <SettingRow title="列表密度" hint="紧凑会收紧卡片之间的间距" label="列表密度">
        {DENSITIES.map(({ id, label }) => <Choice key={id} checked={density === id} onClick={() => setDensity(writeDensity(id))}>{label}</Choice>)}
      </SettingRow>
      <SettingRow title="动效" hint="减少会关掉位移与渐入" label="动效">
        {MOTIONS.map(({ id, label }) => <Choice key={id} checked={motion === id} onClick={() => setMotion(writeMotion(id))}>{label}</Choice>)}
      </SettingRow>
    </section>

    <section className="settingsGroup">
      <header className="settingsGroupHead">
        <Text as="h2" size="heading">默认键盘</Text>
        <Text size="meta" tone="muted">进入游戏后仍可在工具栏里开关和调整。</Text>
      </header>
      <SettingRow title="键盘" hint="进游戏时默认是否显示" label="键盘是否显示">
        <Choice checked={keypad.visible} onClick={() => setKeypad({ visible: true })}>显示</Choice>
        <Choice checked={!keypad.visible} onClick={() => setKeypad({ visible: false })}>隐藏</Choice>
      </SettingRow>
      <SettingRow title="画面缩放" hint="游戏画面怎么撑满屏幕" label="画面缩放">
        {FITS.map(({ id, label }) => <Choice key={id} checked={keypad.fit === id} onClick={() => setKeypad({ fit: id })}>{label}</Choice>)}
      </SettingRow>
    </section>

    <section className="settingsGroup">
      <header className="settingsGroupHead">
        <Text as="h2" size="heading">隐私与数据</Text>
        <Text size="meta" tone="muted">匿名统计只包含随机设备标识、游戏与时长，不含昵称和存档内容；关闭后立即停止发送并清空待发队列。</Text>
      </header>
      <SettingRow title="匿名使用统计" hint="关闭后，排队未发送的事件也会删除" label="匿名使用统计">
        <Choice checked={analytics} onClick={() => setAnalytics(writeAnalytics(true))}>开启</Choice>
        <Choice checked={!analytics} onClick={() => { writeAnalytics(false); setAnalytics(false) }}>关闭</Choice>
      </SettingRow>
    </section>

    <SurfaceCard padding="none" className="settingsLinks">
      <ListRow as="button" type="button" className="settingsLink" title="存档中心" subtitle="查看、导出、导入三套存档" onClick={onOpenSaves} actions={<span className="settingsChevron" aria-hidden="true">›</span>} />
      <ListRow as="button" type="button" className="settingsLink" title="备份与恢复" subtitle="本机备份包、导入预览与云备份状态" onClick={onOpenBackup} actions={<span className="settingsChevron" aria-hidden="true">›</span>} />
      <ListRow as="button" type="button" className="settingsLink" title="我的 / 设备" subtitle="本机玩家、存储和设备信息" onClick={onOpenProfile} actions={<span className="settingsChevron" aria-hidden="true">›</span>} />
      <ListRow as="button" type="button" className="settingsLink" title="隐私说明" subtitle="本机数据、匿名统计与第三方资源" onClick={onOpenPrivacy} actions={<span className="settingsChevron" aria-hidden="true">›</span>} />
      <ListRow as="button" type="button" className="settingsLink" title="关于与更新" subtitle="版本、构建与开源许可" onClick={onOpenAbout} actions={<span className="settingsChevron" aria-hidden="true">›</span>} />
      <ListRow title="本机存储" subtitle={storage ? `已用 ${bytesText(storage.usage)} / 可用 ${bytesText(storage.quota)}` : '读取中…'} meta="存档随站点数据清除" />
    </SurfaceCard>

    <section className="settingsGroup isDanger">
      <button type="button" className="settingsDangerRow" onClick={async () => {
        if (!await confirm('只会删除本机的打开次数与排行，不影响游戏和存档。', '清除记录')) return
        try { localStorage.removeItem('xiaochao-play-history') } catch {}
        Toast.show({ content: '本机游玩记录已清除' })
      }}>
        <span><b>清除本机游玩记录</b><small>只删除打开次数与排行，不影响游戏和存档</small></span>
        <em>清除</em>
      </button>
    </section>
  </div>
}