import { Button, DotLoading, Input, Selector, Tag, TextArea, Toast } from 'antd-mobile'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SubPage } from '../components/SubPage.jsx'
import { useConfirm } from '../components/use-confirm.js'
import { isEmbeddedHost } from '../online.js'
import './admin.css'

const STATUS = [
  { id: 'draft', label: '草稿', color: 'default' },
  { id: 'published', label: '已发布', color: 'success' },
  { id: 'archived', label: '已下线', color: 'warning' },
]
const FIELD_LABELS = { kind: '类型', version: '版本号', title: '标题', body: '正文', url: '详情链接', link_text: '按钮文案', download_url: '下载地址', display: '显示方式', start: '开始时间', end: '结束时间' }
const ERRORS = {
  wrong_password: '密码错误',
  too_many_attempts: '尝试次数过多，请 1 分钟后再试',
  version_exists: '该版本的新版本公告已存在',
  not_found: '内容不存在，可能已被删除',
  notices_unavailable: '公告数据暂时无法读取',
}

class AdminRequestError extends Error {
  constructor(status, code, field) {
    super(field ? `「${FIELD_LABELS[field] || field}」填写有误` : ERRORS[code] || `请求失败（${status}）`)
    this.status = status
  }
}

// The session cookie is HttpOnly and scoped to /api/admin; every write is JSON so the server's CSRF check passes.
async function api(method, path, body) {
  const write = method !== 'GET'
  const response = await fetch(`/api/admin/${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: write ? { 'Content-Type': 'application/json' } : {},
    body: write ? JSON.stringify(body ?? {}) : undefined,
  })
  if (response.status === 204) return null
  const value = await response.json().catch(() => null)
  if (!response.ok) throw new AdminRequestError(response.status, value?.error, value?.field)
  return value
}

const formatTime = iso => (iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '')
// <input type="datetime-local"> works in local time without a zone; the server stores UTC ISO.
const toLocalInput = iso => (iso ? new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const fromLocalInput = value => (value ? new Date(value).toISOString() : '')

const emptyDraft = kind => ({ kind, version: '', title: '', body: '', url: '', link_text: '', download_url: '', display: 'popup', start: '', end: '' })

// What was being edited when the page was left some way that cannot ask first (the browser's back button): it is there
// again when the page is opened again.
let unfinished = null

function NoticeForm({ initial, onCancel, onSaved }) {
  const creating = !initial.id
  const [draft, setDraft] = useState(() => (unfinished?.initial === initial ? unfinished.draft : { ...emptyDraft(initial.kind), ...initial, start: toLocalInput(initial.start), end: toLocalInput(initial.end) }))
  const [saving, setSaving] = useState(false)
  useEffect(() => { unfinished = { initial, draft } }, [initial, draft])
  const set = field => value => setDraft(current => ({ ...current, [field]: value }))
  const release = draft.kind === 'release'

  async function save() {
    // Every editable field is sent; an empty one clears it on the server.
    const fields = { title: draft.title, body: draft.body, start: fromLocalInput(draft.start), end: fromLocalInput(draft.end) }
    if (release) fields.download_url = draft.download_url
    else Object.assign(fields, { url: draft.url, link_text: draft.url && draft.display === 'popup' ? draft.link_text : '', display: draft.display })
    setSaving(true)
    try {
      const saved = creating
        ? await api('POST', 'notices', { kind: draft.kind, ...(release ? { version: draft.version } : {}), ...fields })
        : await api('PUT', `notices/${encodeURIComponent(initial.id)}`, fields)
      onSaved(saved)
    } catch (error) {
      Toast.show({ content: error.message })
    } finally { setSaving(false) }
  }

  return (
    <section className="adminForm" aria-label={creating ? '新建' : '编辑'}>
      <h2>{creating ? (release ? '新建新版本公告' : '新建公告') : '编辑'}</h2>
      {creating && (
        <label>类型<Selector columns={2} value={[draft.kind]} onChange={value => value[0] && set('kind')(value[0])}
          options={[{ label: '普通公告', value: 'announcement' }, { label: '新版本', value: 'release' }]} /></label>
      )}
      {release && (creating
        ? <label>版本号<Input placeholder="例如 1.1.0" value={draft.version} onChange={set('version')} /></label>
        : <p className="adminMuted">版本 v{draft.version}</p>)}
      <label>标题<Input maxLength={80} value={draft.title} onChange={set('title')} /></label>
      <label>正文（纯文本，按原样换行）<TextArea rows={6} maxLength={4000} showCount value={draft.body} onChange={set('body')} /></label>
      {release
        ? <label>安装包下载地址（https）<Input value={draft.download_url} onChange={set('download_url')} /></label>
        : <>
          <label>详情链接（可选，https）<Input value={draft.url} onChange={set('url')} /></label>
          {draft.display !== 'banner' && draft.url && <label>按钮文案（可选，默认「查看详情」）<Input maxLength={8} placeholder="查看详情" value={draft.link_text} onChange={set('link_text')} /></label>}
          <label>显示方式<Selector columns={2} value={[draft.display]} onChange={value => value[0] && set('display')(value[0])}
            options={[{ label: '弹窗', value: 'popup' }, { label: '顶部横幅', value: 'banner' }]} /></label>
        </>}
      <label>开始时间（可选）<input className="adminTime" type="datetime-local" value={draft.start} onChange={event => set('start')(event.target.value)} /></label>
      <label>结束时间（可选）<input className="adminTime" type="datetime-local" value={draft.end} onChange={event => set('end')(event.target.value)} /></label>
      <div className="adminActions">
        <Button color="primary" loading={saving} onClick={save}>{creating ? '保存为草稿' : '保存'}</Button>
        <Button onClick={onCancel}>取消</Button>
      </div>
    </section>
  )
}

function NoticeRow({ notice, onEdit, onAction }) {
  const release = notice.kind === 'release'
  return (
    <li className="adminNotice">
      <div className="adminNoticeHead">
        <Tag color={release ? 'primary' : 'default'}>{release ? `新版本 v${notice.version}` : notice.display === 'banner' ? '横幅公告' : '弹窗公告'}</Tag>
        <strong>{notice.title}</strong>
      </div>
      <p className="adminMuted">
        更新于 {formatTime(notice.updated_at)}
        {notice.published_at && ` · 发布于 ${formatTime(notice.published_at)}`}
        {(notice.start || notice.end) && ` · 有效期 ${formatTime(notice.start) || '不限'} 至 ${formatTime(notice.end) || '不限'}`}
      </p>
      <div className="adminActions">
        <Button size="small" onClick={() => onEdit(notice)}>编辑</Button>
        {notice.status !== 'published' && <Button size="small" color="primary" onClick={() => onAction(notice, 'publish')}>发布</Button>}
        {notice.status === 'published' && <Button size="small" onClick={() => onAction(notice, 'archive')}>下线</Button>}
        <Button size="small" color="danger" fill="outline" onClick={() => onAction(notice, 'delete')}>删除</Button>
      </div>
    </li>
  )
}

function Dashboard({ guard, onSignedOut }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(unfinished?.initial || null)
  const closeForm = () => {
    unfinished = null
    setEditing(null)
  }
  const confirm = useConfirm()
  const [syncing, setSyncing] = useState(false)

  const fail = useCallback((cause) => {
    if (cause.status === 401) onSignedOut()
    else Toast.show({ content: cause.message })
  }, [onSignedOut])

  const load = useCallback(() => api('GET', 'notices').then((value) => { setData(value); setError('') }, (cause) => {
    if (cause.status === 401) onSignedOut()
    else setError(cause.message)
  }), [onSignedOut])

  useEffect(() => { load() }, [load])

  async function act(notice, action) {
    if (action === 'delete') {
      if (!await confirm(`删除「${notice.title}」后无法恢复，确定删除吗？`, '删除')) return
    }
    try {
      if (action === 'delete') await api('DELETE', `notices/${encodeURIComponent(notice.id)}`)
      else await api('POST', `notices/${encodeURIComponent(notice.id)}/${action}`)
      Toast.show({ content: { publish: '已发布', archive: '已下线', delete: '已删除' }[action] })
      await load()
    } catch (cause) { fail(cause) }
  }

  async function sync() {
    setSyncing(true)
    try {
      const result = await api('POST', 'releases/sync')
      Toast.show({ content: result.last_error ? `同步失败：${result.last_error}` : result.created.length ? `已新建草稿：v${result.created.join('、v')}` : '没有新的版本' })
      await load()
    } catch (cause) { fail(cause) } finally { setSyncing(false) }
  }

  async function signOut() {
    try { await api('POST', 'logout') } catch {}
    onSignedOut()
  }

  // The page's back button leaves the form before it leaves the page.
  useEffect(() => {
    guard.current = editing ? async () => {
      if (await confirm('放弃正在编辑的内容？', '放弃')) closeForm()
    } : null
    return () => { guard.current = null }
  }, [editing])
  if (editing) return <NoticeForm initial={editing} onCancel={closeForm} onSaved={() => { if (unfinished?.initial === editing) unfinished = null; setEditing((current) => (current === editing ? null : current)); load() }} />
  if (error) return <div className="status" role="alert">{error} <Button size="small" onClick={load}>重试</Button></div>
  if (!data) return <div className="status" role="status"><DotLoading /> 加载中</div>

  return <>
    <div className="adminActions">
      <Button color="primary" onClick={() => setEditing(emptyDraft('announcement'))}>新建公告</Button>
      <Button onClick={() => setEditing(emptyDraft('release'))}>新建新版本公告</Button>
      <Button loading={syncing} onClick={sync}>立即同步新版本</Button>
      <Button fill="none" onClick={signOut}>退出登录</Button>
    </div>
    <p className="adminMuted">
      上次同步：{data.sync.last_sync_at ? formatTime(data.sync.last_sync_at) : '尚未同步'}
      {data.sync.last_error && `（失败：${data.sync.last_error}）`}
    </p>
    {STATUS.map(({ id, label, color }) => {
      const items = data.notices.filter(notice => notice.status === id)
        .sort((a, b) => (b.published_at || b.updated_at).localeCompare(a.published_at || a.updated_at))
      return (
        <section key={id} className="adminGroup" aria-label={label}>
          <h2><Tag color={color} fill="outline">{label}</Tag> {items.length} 条</h2>
          {items.length ? <ul>{items.map(notice => <NoticeRow key={notice.id} notice={notice} onEdit={setEditing} onAction={act} />)}</ul> : <p className="adminMuted">暂无</p>}
        </section>
      )
    })}
  </>
}

function Login({ onSignedIn }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('POST', 'login', { password })
      // A Secure cookie is dropped over plain HTTP (except on localhost), so the login "succeeds" but no session sticks.
      try { await api('GET', 'session') } catch { setError('登录成功，但浏览器没有保存会话：后台需要通过 HTTPS 或在本机 localhost 访问。'); return }
      onSignedIn()
    } catch (cause) { setError(cause.message) } finally { setBusy(false) }
  }

  return (
    <form className="adminForm" onSubmit={submit}>
      <label>管理密码<Input type="password" autoComplete="current-password" value={password} onChange={setPassword} /></label>
      {error && <p className="adminError" role="alert">{error}</p>}
      <div className="adminActions"><Button color="primary" type="submit" loading={busy} disabled={!password}>登录</Button></div>
    </form>
  )
}

/** #/admin: publish new-version popups and announcements. Loaded on demand, never part of the lobby bundle. */
export function AdminPage({ onBack }) {
  // What the page's back button does instead while something is open in it.
  const guard = useRef(null)
  const [state, setState] = useState(() => (isEmbeddedHost() ? 'embedded' : 'checking'))

  useEffect(() => {
    if (state !== 'checking') return
    api('GET', 'session').then(() => setState('signed-in'), cause => setState(cause.status === 404 ? 'disabled' : 'signed-out'))
  }, [state])

  return (
    <SubPage title="公告管理" onBack={() => (guard.current || onBack)()}><div className="adminPage">
      {state === 'embedded' && <p className="status">管理后台请在电脑或手机浏览器中打开本站的 #/admin 使用。</p>}
      {state === 'checking' && <div className="status" role="status"><DotLoading /> 加载中</div>}
      {state === 'disabled' && <p className="status">后台未启用：服务端没有设置管理员密码。</p>}
      {state === 'signed-out' && <Login onSignedIn={() => setState('signed-in')} />}
      {state === 'signed-in' && <Dashboard guard={guard} onSignedOut={() => setState('signed-out')} />}
    </div></SubPage>
  )
}
