import { Button } from 'antd-mobile'
import { useState } from 'react'
import { useUpdateNotices } from './UpdateNotices.jsx'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

/** L1 通知中心 page: the same feed as the header sheet, but a shareable deep page. */
export function NoticesPage() {
  const notices = useUpdateNotices(true)
  const [openId, setOpenId] = useState('')
  const open = notices.entries.find((item) => item.id === openId)
  if (notices.status === 'error') return <StateView state="error" title="公告加载失败" description="检查网络后再试。" action={<Button size="small" fill="outline" onClick={notices.retry}>重试</Button>} />
  if (notices.status === 'loading' && !notices.entries.length) return <StateView state="loading" title="正在读取公告" />
  if (!notices.entries.length) return <StateView state="empty" title="还没有公告" description="维护和版本通知会出现在这里。" />
  return <div className="settingsPage">
    <SurfaceCard padding="none">
      {notices.entries.map((item) => <SurfaceCard key={item.id} as="article" padding="md" className="noticePageItem">
        <button type="button" className="noticePageButton" onClick={() => { setOpenId(openId === item.id ? '' : item.id); notices.markRead(item.id) }}>
          <Text as="strong" size="body" weight={700}>{item.title}</Text>
          <Text size="meta" tone={notices.seen.has(item.id) ? 'muted' : 'accent'}>{notices.seen.has(item.id) ? '已读' : '未读'}</Text>
        </button>
        {(openId === item.id || open?.id === item.id) && <Text as="p" size="body" tone="muted" className="noticePageBody">{item.body}</Text>}
      </SurfaceCard>)}
    </SurfaceCard>
  </div>
}