import { Button } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { resolveGameForSave } from '../continue-playing.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './save-center.css'

const PLATFORM_OF_KIND = { j2me: 'j2me', flash: 'flash', maopao: 'mrp', html5: 'html5' }
const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }

/** Home 「继续游戏」: the newest save of this library tab, with a direct start and a way into the save centre. */
export function ContinuePlaying({ kind, games, onPlay, onOpenSaves }) {
  const platform = PLATFORM_OF_KIND[kind]
  const catalog = useMemo(() => (platform ? createSaveLibraryCatalog() : null), [platform])
  const [row, setRow] = useState(null)
  const [game, setGame] = useState(null)
  useEffect(() => {
    let alive = true
    setRow(null)
    setGame(null)
    if (!catalog) return undefined
    catalog.list({ platform }).then((rows) => {
      if (!alive || !rows?.length) return
      const newest = rows[0]
      const match = resolveGameForSave(newest, games)
      if (!match) return
      setRow(newest)
      setGame(match)
    }).catch(() => {})
    return () => { alive = false }
  }, [catalog, platform, games])
  if (!row || !game) return null
  return <SurfaceCard className="continuePlaying" padding="md">
    <div className="continuePlayingHead">
      <Text size="label" tone="accent">继续游戏</Text>
      <Text size="meta" tone="muted">{PLATFORM_LABEL[row.platform] || row.platform}</Text>
    </div>
    <Text as="h3" size="heading">{game.name}</Text>
    <Text size="meta" tone="muted">{row.slot} · {flashSaveStamp(row.at)}{row.kind === 'auto' ? ' · 自动备份' : ''}</Text>
    <div className="continuePlayingActions">
      <Button color="primary" onClick={() => onPlay(game)}>
        <Text as="span" weight={700}>继续</Text>
      </Button>
      <Button fill="outline" onClick={onOpenSaves}>
        <Text as="span">存档中心</Text>
      </Button>
    </div>
  </SurfaceCard>
}