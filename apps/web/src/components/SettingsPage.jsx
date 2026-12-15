import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { DENSITIES, MOTIONS, readDensity, readMotion, writeDensity, writeMotion } from '../preferences.js'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { THEMES, useGlass, useTheme } from '../theme.js'
import { Chip } from './Chip.js'
import { ListRow } from './ListRow.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const FITS = [{ id: 'contain', label: '完整画面' }, { id: 'width', label: '填满宽度' }, { id: 'height', label: '填满高度' }]
const bytesText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/** L1 设置: theme/material, the default phone keypad and local data. */
export function SettingsPage({ onOpenSaves, onOpenProfile, onOpenBackup }) {
  const [theme, setTheme] = useTheme()
  const [glass, setGlass] = useGlass()
  const [keypad, setKeypad] = useKeypadPrefs('phone')
  const [storage, setStorage] = useState(null)
  const [density, setDensity] = useState(readDensity)
  const [motion, setMotion] = useState(readMotion)
  useEffect(() => {
    navigator.storage?.estimate?.().then(setStorage).catch(() => {})
  }, [])
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text as="h2" size="heading">外观</Text>
      <Text size="meta" tone="muted">颜色主题和材质是两件事：换主题不会关掉毛玻璃。</Text>
      <div className="settingsChips" role="group" aria-label="颜色主题">
        {THEMES.map(({ id, label }) => <Chip key={id} selected={theme === id} onClick={() => setTheme(id)}>{label}</Chip>)}
      </div>
      <div className="settingsChips" role="group" aria-label="材质">
        <Chip selected={glass && theme !== 'contrast'} onClick={() => { if (theme !== 'contrast') setGlass(!glass) }}>毛玻璃材质</Chip>
        <Chip selected={!glass || theme === 'contrast'} onClick={() => { if (theme !== 'contrast') setGlass(false) }}>纯色表面</Chip>
      </div>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h2" size="heading">布局与动效</Text>
      <Text size="meta" tone="muted">密度影响列表间距；动效可选择跟随系统的减少动态效果。</Text>
      <div className="settingsChips" role="group" aria-label="密度">
        {DENSITIES.map(({ id, label }) => <Chip key={id} selected={density === id} onClick={() => setDensity(writeDensity(id))}>{label}</Chip>)}
      </div>
      <div className="settingsChips" role="group" aria-label="动效">
        {MOTIONS.map(({ id, label }) => <Chip key={id} selected={motion === id} onClick={() => setMotion(writeMotion(id))}>{label}</Chip>)}
      </div>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h2" size="heading">默认键盘</Text>
      <Text size="meta" tone="muted">进入游戏后仍可在工具栏里开关和调整。</Text>
      <div className="settingsChips" role="group" aria-label="键盘是否显示">
        <Chip selected={keypad.visible} onClick={() => setKeypad({ visible: true })}>显示</Chip>
        <Chip selected={!keypad.visible} onClick={() => setKeypad({ visible: false })}>隐藏</Chip>
      </div>
      <div className="settingsChips" role="group" aria-label="画面缩放">
        {FITS.map(({ id, label }) => <Chip key={id} selected={keypad.fit === id} onClick={() => setKeypad({ fit: id })}>{label}</Chip>)}
      </div>
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="存档中心" subtitle="查看、导出、导入三套存档" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开存档中心" onClick={onOpenSaves}>›</Button>} />
      <ListRow title="备份与恢复" subtitle="本机备份包、导入预览与云备份状态" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开备份与恢复" onClick={onOpenBackup}>›</Button>} />
      <ListRow title="我的 / 设备" subtitle="本机玩家、存储和设备信息" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开我的与设备" onClick={onOpenProfile}>›</Button>} />
      <ListRow title="本机存储" subtitle={storage ? `已用 ${bytesText(storage.usage)} / 可用 ${bytesText(storage.quota)}` : '读取中…'} meta="存档随站点数据清除" />
    </SurfaceCard>
  </div>
}