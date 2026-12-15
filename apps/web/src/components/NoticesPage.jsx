import { Button } from 'antd-mobile'
import { useState } from 'react'
import { useUpdateNotices } from './UpdateNotices.jsx'
import { BrandMark } from '../brand/Brand.jsx'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

/** L1 通知中心 page: the same feed as the header sheet, but a shareable deep page. */
export function NoticesPage() {
  const notices = useUpdateNotices(true)
  const [openId, setOpenId] = useState('')
  const [filter, setFilter] = useState('all')
  const open = notices.entries.find((item) => item.id === openId)
  const unread = notices.entries.filter((item) => !notices.seen.has(item.id)).length
  const shown = filter === 'unread' ? notices.entries.filter((item) => !notices.seen.has(item.id)) : notices.entries
  if (notices.status === 'error') return <StateView state="error" title="公告加载失败" description="检查网络后再试。" action={<Button size="small" fill="outline" onClick={notices.retry}>重试</Button>} />
  if (notices.status === 'loading' && !notices.entries.length) return <StateView state="loading" title="正在读取公告" />
  if (!notices.entries.length) return <StateView state="empty" icon={<BrandMark />} title="还没有公告" description="维护和版本通知会出现在这里。" />
  return <div className="settingsPage">
    <div className="noticeFilterRow">
      <div className="noticeFilters" role="tablist" aria-label="公告筛选">
        <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>全部</button>
        <button type="button" role="tab" aria-selected={filter === 'unread'} className={filter === 'unread' ? 'on' : ''} onClick={() => setFilter('unread')}>未读 {unread ? `(${unread})` : ''}</button>
      </div>
      {unread > 0 && <Button size="mini" fill="none" onClick={notices.markAllRead}>全部已读</Button>}
    </div>
    <SurfaceCard padding="none">
      {shown.length === 0 ? <p className="noticeCenterEmpty">没有未读公告</p> : shown.map((item) => <SurfaceCard key={item.id} as="article" padding="md" className="noticePageItem">
        <button type="button" className="noticePageButton" onClick={() => { setOpenId(openId === item.id ? '' : item.id); notices.markRead(item.id) }}>
          <Text as="strong" size="body" weight={700}>{item.title}</Text>
          <Text size="meta" tone={notices.seen.has(item.id) ? 'muted' : 'accent'}>{notices.seen.has(item.id) ? '已读' : '未读'}</Text>
        </button>
        {(openId === item.id || open?.id === item.id) && <Text as="p" size="body" tone="muted" className="noticePageBody">{item.body}</Text>}
      </SurfaceCard>)}
    </SurfaceCard>
  </div>
}