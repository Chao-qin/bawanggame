import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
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
        <Chip selected={glass} onClick={() => setGlass(!glass)}>毛玻璃材质</Chip>
        <Chip selected={!glass} onClick={() => setGlass(false)}>纯色表面</Chip>
      </div>
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="布局方案" subtitle="B+ 现代媒体库：4 个主导航、封面卡与玻璃底栏，随当前版本自动应用" meta="自动" />
      <ListRow title="密度" subtitle="舒适，按屏幕宽度自动选择" meta="自动" />
      <ListRow title="动效" subtitle="标准，遵循系统减少动态效果" meta="跟随系统 · 自动" />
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
      <ListRow title="存档中心" subtitle="查看、导出、导入三套存档" actions={<Button size="small" fill="outline" onClick={onOpenSaves}>打开</Button>} />
      <ListRow title="备份与恢复" subtitle="本机备份包、导入预览与云备份状态" actions={<Button size="small" fill="outline" onClick={onOpenBackup}>打开</Button>} />
      <ListRow title="我的 / 设备" subtitle="本机玩家、存储和设备信息" actions={<Button size="small" fill="outline" onClick={onOpenProfile}>打开</Button>} />
      <ListRow title="本机存储" subtitle={storage ? `已用 ${bytesText(storage.usage)} / 可用 ${bytesText(storage.quota)}` : '读取中…'} meta="存档随站点数据清除" />
    </SurfaceCard>
  </div>
}