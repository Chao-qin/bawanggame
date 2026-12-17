import { Button, Toast } from 'antd-mobile'
import { useState } from 'react'
import { claimAccount, loginAccount, logoutAccount, readAccount, registerAccount } from '../account.js'
import { normalizeUsername, passwordProblem, usernameProblem } from '../auth-validation.js'
import { NAME_MAX, normalizeName, writeProfile } from '../profile.js'
import { AVATAR_GROUPS, avatarLabel, PlayerAvatar } from './PlayerAvatar.jsx'
import './login-page.css'

const DEFAULT_AVATAR = 'knight'

/** 账号：log in, create an account, or log out. One page for both modes so the account is never far away. */
export function LoginPage({ onBack, onDone }) {
  const [account, setAccount] = useState(() => readAccount())
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(DEFAULT_AVATAR)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const done = (user) => {
    writeProfile({ name: user.name, avatar: user.avatar })
    setAccount(readAccount())
    setPassword('')
    setError('')
    Toast.show({ content: mode === 'register' ? '账号已创建' : '已登录' })
    onDone?.()
  }

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    const nameProblem = mode === 'register' ? (!normalizeName(name) ? '请填写昵称' : '') : ''
    const problem = nameProblem || usernameProblem(username) || passwordProblem(password)
    if (problem) { setError(problem); return }
    setBusy(true)
    setError('')
    try {
      const user = mode === 'register'
        ? await registerAccount({ username: normalizeUsername(username), password, name: normalizeName(name), avatar })
        : await loginAccount({ username: normalizeUsername(username), password })
      done(user)
    } catch (why) {
      setError(why?.message || '暂时无法完成，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  const claim = async (event) => {
    event.preventDefault()
    if (busy) return
    const problem = usernameProblem(username) || passwordProblem(password)
    if (problem) { setError(problem); return }
    setBusy(true)
    setError('')
    try {
      const user = await claimAccount({ username: normalizeUsername(username), password })
      setAccount(readAccount())
      setPassword('')
      Toast.show({ content: '用户名和密码已设置' })
    } catch (why) {
      setError(why?.message || '设置失败，请稍后再试')
    } finally { setBusy(false) }
  }

  const signOut = async () => {
    setBusy(true)
    try {
      await logoutAccount()
      setAccount(null)
      setMode('login')
      setUsername('')
      setPassword('')
      Toast.show({ content: '已退出登录' })
    } finally { setBusy(false) }
  }

  if (account) {
    const user = account.user
    if (!user.username) {
      // A device account from before usernames existed: keep the session, add credentials in place.
      return <div className="loginPage">
        <section className="loginAccount">
          <PlayerAvatar id={user.avatar} size={64} />
          <div><b>{user.name}</b><small>本机账号 · 还没有用户名</small></div>
        </section>
        <p className="loginNote">给这个账号设置用户名和密码，之后换设备就能用它们登录。</p>
        <form className="loginForm" onSubmit={claim}>
          <label className="loginField"><span>用户名</span>
            <input value={username} placeholder="字母、数字、下划线，3–20 位" autoComplete="username" autoCapitalize="none" spellCheck={false}
              onChange={(event) => { setUsername(event.target.value); setError('') }} aria-label="用户名" /></label>
          <label className="loginField"><span>密码</span>
            <input type="password" value={password} placeholder="至少 8 位" autoComplete="new-password"
              onChange={(event) => { setPassword(event.target.value); setError('') }} aria-label="密码" /></label>
          {error && <p className="loginError" role="alert">{error}</p>}
          <Button type="submit" color="primary" size="large" block loading={busy}>设置用户名和密码</Button>
        </form>
        <div className="loginActions">
          <Button fill="outline" onClick={onBack}>返回</Button>
          <Button color="danger" fill="outline" loading={busy} onClick={signOut}>退出登录</Button>
        </div>
      </div>
    }
    return <div className="loginPage">
      <section className="loginAccount">
        <PlayerAvatar id={user.avatar} size={64} />
        <div><b>{user.name}</b><small>@{user.username}</small></div>
      </section>
      <p className="loginNote">换设备时，用同一个用户名和密码登录，游戏圈身份和云备份就能对上。</p>
      <div className="loginActions">
        <Button fill="outline" onClick={onBack}>返回</Button>
        <Button color="danger" fill="outline" loading={busy} onClick={signOut}>退出登录</Button>
      </div>
    </div>
  }

  return <div className="loginPage">
    <div className="loginTabs" role="tablist" aria-label="登录或创建账号">
      <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'isOn' : ''} onClick={() => { setMode('login'); setError('') }}>登录</button>
      <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'isOn' : ''} onClick={() => { setMode('register'); setError('') }}>创建账号</button>
    </div>

    <form className="loginForm" onSubmit={submit}>
      {mode === 'register' && <div className="loginAvatarRow">
        <span>头像</span>
        <div className="loginAvatars" role="radiogroup" aria-label="选择头像">
          {AVATAR_GROUPS.flatMap((group) => group.ids).map((id) => <button key={id} type="button" role="radio" aria-checked={avatar === id}
            aria-label={avatarLabel(id)} title={avatarLabel(id)}
            className={'avatarPick' + (avatar === id ? ' isOn' : '')} onClick={() => setAvatar(id)}>
            <PlayerAvatar id={id} size={38} />
          </button>)}
        </div>
      </div>}
      {mode === 'register' && <label className="loginField">
        <span>昵称</span>
        <input value={name} maxLength={NAME_MAX * 2} placeholder="比如：阿潮" autoComplete="nickname"
          onChange={(event) => { setName(event.target.value); setError('') }} aria-label="昵称" />
      </label>}
      <label className="loginField">
        <span>用户名</span>
        <input value={username} placeholder="字母、数字、下划线，3–20 位" autoComplete="username" autoCapitalize="none" spellCheck={false}
          onChange={(event) => { setUsername(event.target.value); setError('') }} aria-label="用户名" />
      </label>
      <label className="loginField">
        <span>密码</span>
        <input type="password" value={password} placeholder={mode === 'register' ? '至少 8 位' : '输入密码'}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          onChange={(event) => { setPassword(event.target.value); setError('') }} aria-label="密码" />
      </label>

      {error && <p className="loginError" role="alert">{error}</p>}

      <Button type="submit" color="primary" size="large" block loading={busy}>{mode === 'register' ? '创建账号' : '登录'}</Button>
      <p className="loginSwitch">
        {mode === 'register' ? '已经有账号？' : '还没有账号？'}
        <button type="button" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError('') }}>
          {mode === 'register' ? '去登录' : '创建一个'}
        </button>
      </p>
    </form>
  </div>
}