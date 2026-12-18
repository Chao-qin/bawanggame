import { useRefresher } from '../refresher.js'
import { Button, Toast } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { deletePost, fetchComments, fetchFeed, publishComment, publishPost, relativeTime, toggleLike } from '../circle.js'
import { useBPlusGames } from './BPlusHome.jsx'
import { readIdentity } from '../identity.js'
import { PickerSelect } from './PickerSelect.jsx'
import { PlayerAvatar } from './PlayerAvatar.jsx'
import { StateView } from './StateView.js'
import { Text } from './Text.js'
import './circle.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: 'HTML5', libretro: '经典主机', 'local-revival': 'MRP' }
const TEXT_MAX = 400
const gameKey = (game) => `${game.kind}:${game.file}`

function HeartIcon({ filled = false }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16">
    <path d="M12 20s-7-4.4-7-9.2A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.8C19 15.6 12 20 12 20z"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
}

function CommentIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16">
    <path d="M20 12a7 7 0 0 1-7 7H8l-4 3 1-4.2A7 7 0 1 1 20 12z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
}

function PostCard({ post, onLike, onDelete, onComment }) {
  const [open, setOpen] = useState(false)
  const [comments, setComments] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const openComments = async () => {
    const next = !open
    setOpen(next)
    if (next && comments === null) {
      try { setComments(await fetchComments(post.id)) } catch { setComments([]) }
    }
  }

  const send = async () => {
    const value = text.trim()
    if (!value || busy) return
    setBusy(true)
    try {
      const result = await publishComment(post.id, value)
      setComments((list) => [...(list || []), result.comment])
      setText('')
      onComment?.(post.id)
    } catch (error) {
      Toast.show({ content: error.message })
    } finally { setBusy(false) }
  }

  return <article className="circlePost">
    <header className="circlePostHead">
      <PlayerAvatar id={post.author.avatar} size={36} />
      <span className="circlePostWho">
        <b>{post.author.name}{post.mine && <em>我</em>}</b>
        <small>{relativeTime(post.created_at)}</small>
      </span>
      {post.mine && <button type="button" className="circleDelete" onClick={() => onDelete?.(post)}>删除</button>}
    </header>

    <p className="circlePostText">{post.text}</p>

    {post.game && <div className="circleGame">
      {post.game.icon
        ? <img src={post.game.icon} alt="" loading="lazy" />
        : <span className="circleGameFallback" aria-hidden="true">{Array.from(post.game.name || '游')[0]}</span>}
      <span><b>{post.game.name}</b><small>{PLATFORM_LABEL[post.game.key?.split(':')[0]] || '关联游戏'}</small></span>
    </div>}

    <footer className="circlePostFoot">
      <button type="button" className={'circleAction' + (post.liked ? ' isOn' : '')} onClick={() => onLike?.(post)} aria-pressed={post.liked} aria-label="赞">
        <HeartIcon filled={post.liked} />{post.likes || '赞'}
      </button>
      <button type="button" className={'circleAction' + (open ? ' isOn' : '')} onClick={openComments} aria-expanded={open}>
        <CommentIcon />{post.comments || '评论'}
      </button>
    </footer>

    {open && <div className="circleComments">
      {comments === null ? <Text size="meta" tone="muted">读取评论…</Text>
        : comments.length === 0 ? <Text size="meta" tone="muted">还没有评论，说两句。</Text>
          : comments.map((comment) => <div className="circleComment" key={comment.id}>
            <PlayerAvatar id={comment.author.avatar} size={28} />
            <span><b>{comment.author.name}</b><small>{relativeTime(comment.created_at)}</small><p>{comment.text}</p></span>
          </div>)}
      <div className="circleCommentBox">
        <input value={text} maxLength={200} placeholder="回复这条…" aria-label="写评论"
          onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') send() }} />
        <Button size="small" color="primary" loading={busy} disabled={!text.trim()} onClick={send}>发送</Button>
      </div>
    </div>}
  </article>
}

/** 游戏圈: one feed of what people are playing, tied to the local identity. */
export function CirclePage({ onPlay, refresher }) {
  const games = useBPlusGames()
  const identity = readIdentity()
  const [posts, setPosts] = useState(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [gameKeyValue, setGameKeyValue] = useState('')
  const [sending, setSending] = useState(false)

  const load = () => {
    setError('')
    setPosts(null)
    fetchFeed().then(setPosts).catch((why) => { setError(why.message); setPosts([]) })
  }
  useRefresher(refresher, 'circle', async () => {
    try { setPosts(await fetchFeed()); setError(''); return true }
    catch (why) { setError(why.message); return false }
  })
  useEffect(load, [])

  const options = useMemo(() => {
    const list = (games || []).slice(0, 80).map((game) => ({ value: gameKey(game), label: game.name }))
    return [{ value: '', label: '不关联游戏' }, ...list]
  }, [games])

  const popular = useMemo(() => (games || []).slice(0, 5), [games])
  const selected = (games || []).find((game) => gameKey(game) === gameKeyValue)

  const send = async () => {
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    try {
      const created = await publishPost(value, selected
        ? { key: gameKey(selected), name: selected.name, icon: selected.iconUrl || '' }
        : undefined)
      setPosts((list) => [created, ...(list || [])])
      setText('')
      setGameKeyValue('')
      Toast.show({ content: '已发布到游戏圈' })
    } catch (why) {
      Toast.show({ content: why.message })
    } finally { setSending(false) }
  }

  const like = async (post) => {
    setPosts((list) => (list || []).map((item) => item.id === post.id
      ? { ...item, liked: !item.liked, likes: Math.max(0, (item.likes || 0) + (item.liked ? -1 : 1)) }
      : item))
    try {
      const result = await toggleLike(post.id)
      setPosts((list) => (list || []).map((item) => item.id === post.id ? { ...item, liked: result.liked, likes: result.likes } : item))
    } catch (why) {
      Toast.show({ content: why.message })
      setPosts((list) => (list || []).map((item) => item.id === post.id
        ? { ...item, liked: post.liked, likes: post.likes }
        : item))
    }
  }

  const remove = async (post) => {
    try {
      await deletePost(post.id)
      setPosts((list) => (list || []).filter((item) => item.id !== post.id))
    } catch (why) { Toast.show({ content: why.message }) }
  }

  return <div className="circlePage">
    <header className="circleHead">
      <div>
        <h1>游戏圈</h1>
        <p>大家正在玩什么、卡在哪、发现了什么。以本机身份发言，不需要账号。</p>
      </div>
    </header>

    <div className="circleLayout">
      <div className="circleMain">
        <section className="circleComposer">
          <div className="circleComposerTop">
            <PlayerAvatar id={identity.avatar} size={40} />
            <div><b>{identity.name}</b><small>以本机身份发布</small></div>
          </div>
          <textarea value={text} maxLength={TEXT_MAX} rows={3} placeholder="刚玩了哪一局？卡在哪一关？说说看。"
            aria-label="写一条动态" onChange={(event) => setText(event.target.value)} />
          <div className="circleComposerFoot">
            <PickerSelect className="circleGamePick" value={gameKeyValue} options={options} onChange={setGameKeyValue}
              title="关联游戏" placeholder="关联游戏" aria-label="关联游戏" />
            <span className="circleCount">{Array.from(text).length}/{TEXT_MAX}</span>
            <Button color="primary" loading={sending} disabled={!text.trim()} onClick={send}>发布</Button>
          </div>
        </section>

        {posts === null && <StateView state="loading" title="正在读取游戏圈" />}
        {posts !== null && error && <StateView state="error" title="游戏圈没连上" description={error} action={<Button size="small" onClick={load}>重试</Button>} />}
        {posts !== null && !error && posts.length === 0 && <StateView state="empty" title="还没有人发帖" description="发第一条：你刚玩了什么，卡在哪，或者推荐一款。" />}

        {posts !== null && posts.length > 0 && <div className="circleFeed">
          {posts.map((post) => <PostCard key={post.id} post={post} onLike={like} onDelete={remove}
            onComment={(id) => setPosts((list) => (list || []).map((item) => item.id === id ? { ...item, comments: (item.comments || 0) + 1 } : item))} />)}
        </div>}
      </div>

      <aside className="circleSide">
        <section className="circleSideCard">
          <h2>正在热玩</h2>
          {popular.length ? popular.map((game) => <button key={gameKey(game)} type="button" className="circleSideGame" onClick={() => onPlay?.(game)}>
            {game.iconUrl ? <img src={game.iconUrl} alt="" loading="lazy" /> : <span aria-hidden="true">{Array.from(game.name)[0]}</span>}
            <span><b>{game.name}</b><small>{PLATFORM_LABEL[game.kind] || game.kind}</small></span>
          </button>) : <Text size="meta" tone="muted">游戏库还是空的。</Text>}
        </section>
        <section className="circleSideCard">
          <h2>圈规</h2>
          <ul className="circleRules">
            <li>聊游戏，别发广告和无关内容。</li>
            <li>剧透先说一声，给别人留点惊喜。</li>
            <li>你的昵称和头像只存在这台设备，可以随时改。</li>
          </ul>
        </section>
      </aside>
    </div>
  </div>
}