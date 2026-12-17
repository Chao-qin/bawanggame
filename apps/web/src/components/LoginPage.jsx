import { Button, Toast } from 'antd-mobile'
import { useState } from 'react'
import { claimAccount, loginAccount, logoutAccount, readAccount, registerAccount } from '../account.js'
import { normalizeUsername, passwordProblem, usernameProblem } from '../auth-validation.js'
import { cloudBackupAvailable } from '../cloud-backup.js'
import { NAME_MAX, normalizeName, writeProfile } from '../profile.js'
import { AVATAR_GROUPS, avatarLabel, PlayerAvatar } from './PlayerAvatar.jsx'
import './login-page.css'

const DEFAULT_AVATAR = 'knight'

function formatDate(value) {
  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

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
  const [errorField, setErrorField] = useState('')

  const clearError = () => { setError(''); setErrorField('') }
  const fail = (message, field = 'form') => { setError(message); setErrorField(field) }

  const done = (user) => {
    writeProfile({ name: user.name, avatar: user.avatar })
    setAccount(readAccount())
    setPassword('')
    clearError()
    Toast.show({ content: mode === 'register' ? '账号已创建' : '已登录' })
    onDone?.()
  }

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    if (mode === 'register' && !normalizeName(name)) { fail('请填写昵称', 'name'); return }
    const userProblem = usernameProblem(username)
    if (userProblem) { fail(userProblem, 'username'); return }
    const passProblem = passwordProblem(password)
    if (passProblem) { fail(passProblem, 'password'); return }
    setBusy(true)
    clearError()
    try {
      const user = mode === 'register'
        ? await registerAccount({ username: normalizeUsername(username), password, name: normalizeName(name), avatar })
        : await loginAccount({ username: normalizeUsername(username), password })
      done(user)
    } catch (why) {
      const code = why?.code
      const field = code === 'username_taken' ? 'username'
        : code === 'bad_credentials' || code === 'too_many_attempts' ? 'password'
          : 'form'
      fail(why?.message || '暂时无法完成，请稍后再试', field)
    } finally {
      setBusy(false)
    }
  }

  const claim = async (event) => {
    event.preventDefault()
    if (busy) return
    const userProblem = usernameProblem(username)
    if (userProblem) { fail(userProblem, 'username'); return }
    const passProblem = passwordProblem(password)
    if (passProblem) { fail(passProblem, 'password'); return }
    setBusy(true)
    clearError()
    try {
      const user = await claimAccount({ username: normalizeUsername(username), password })
      setAccount(readAccount())
      setPassword('')
      Toast.show({ content: '用户名和密码已设置' })
    } catch (why) {
      fail(why?.message || '设置失败，请稍后再试', why?.code === 'username_taken' ? 'username' : 'form')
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
      clearError()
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
          <div><b>{user.name}</b><small>游客账号 · 还没有用户名和密码</small></div>
        </section>
        <p className="loginNote">设置之后，现在的存档和记录都还在；换设备也能用这组账号登录。</p>
        <form className="loginForm" onSubmit={claim}>
          <label className={`loginField${error && errorField === 'username' ? ' isBad' : ''}`}><span>用户名</span>
            <input value={username} placeholder="字母、数字、下划线，3–20 位" autoComplete="username" autoCapitalize="none" spellCheck={false}
              onChange={(event) => { setUsername(event.target.value); clearError() }} aria-label="用户名" aria-invalid={Boolean(error && errorField === 'username')} />
            {error && errorField === 'username' && <p className="loginError" role="alert">{error}</p>}</label>
          <label className={`loginField${error && errorField === 'password' ? ' isBad' : ''}`}><span>密码</span>
            <input type="password" value={password} placeholder="至少 8 位" autoComplete="new-password"
              onChange={(event) => { setPassword(event.target.value); clearError() }} aria-label="密码" aria-invalid={Boolean(error && errorField === 'password')} />
            {error && errorField === 'password' && <p className="loginError" role="alert">{error}</p>}</label>
          {error && errorField === 'form' && <p className="loginError" role="alert">{error}</p>}
          <Button type="submit" color="primary" size="large" block loading={busy}>设置用户名和密码</Button>
        </form>
        <div className="loginActions">
          <Button fill="outline" onClick={onBack}>以后再说</Button>
          <Button color="danger" fill="outline" loading={busy} onClick={signOut}>退出登录</Button>
        </div>
      </div>
    }
    const created = formatDate(user.created_at)
    return <div className="loginPage">
      <section className="loginAccount">
        <PlayerAvatar id={user.avatar} size={64} />
        <div><b>{user.name}</b><small>@{user.username}</small></div>
      </section>
      <div className="loginFacts">
        <div><b>用户名</b><small>@{user.username} · 注册后不能修改</small></div>
        <div><b>密码</b><small>已设置</small></div>
        {created && <div><b>注册时间</b><small>{created}</small></div>}
        <div><b>登录设备</b><small>本机浏览器 · 最多 8 台</small></div>
        {cloudBackupAvailable() && <div><b>云备份</b><small>最多保留 3 份 · 90 天</small></div>}
      </div>
      <div className="loginActions">
        <Button color="danger" fill="outline" loading={busy} onClick={signOut}>退出登录</Button>
      </div>
    </div>
  }

  return <div className="loginPage">
    <div className="loginTabs" role="tablist" aria-label="登录或创建账号">
      <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'isOn' : ''} onClick={() => { setMode('login'); clearError() }}>登录</button>
      <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'isOn' : ''} onClick={() => { setMode('register'); clearError() }}>创建账号</button>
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
      {mode === 'register' && <label className={`loginField${error && errorField === 'name' ? ' isBad' : ''}`}>
        <span>昵称</span>
        <input value={name} maxLength={NAME_MAX * 2} placeholder="比如：阿潮" autoComplete="nickname"
          onChange={(event) => { setName(event.target.value); clearError() }} aria-label="昵称" aria-invalid={Boolean(error && errorField === 'name')} />
        {error && errorField === 'name' && <p className="loginError" role="alert">{error}</p>}
      </label>}
      <label className={`loginField${error && errorField === 'username' ? ' isBad' : ''}`}>
        <span>用户名</span>
        <input value={username} placeholder="字母、数字、下划线，3–20 位" autoComplete="username" autoCapitalize="none" spellCheck={false}
          onChange={(event) => { setUsername(event.target.value); clearError() }} aria-label="用户名" aria-invalid={Boolean(error && errorField === 'username')} />
        {error && errorField === 'username' && <p className="loginError" role="alert">{error}</p>}
      </label>
      <label className={`loginField${error && errorField === 'password' ? ' isBad' : ''}`}>
        <span>密码</span>
        <input type="password" value={password} placeholder={mode === 'register' ? '至少 8 位' : '输入密码'}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          onChange={(event) => { setPassword(event.target.value); clearError() }} aria-label="密码" aria-invalid={Boolean(error && errorField === 'password')} />
        {error && errorField === 'password' && <p className="loginError" role="alert">{error}</p>}
      </label>

      {mode === 'register' && <p className="loginNote">密码 8–128 位，忘记密码暂时找不回。</p>}
      {error && errorField === 'form' && <p className="loginError" role="alert">{error}</p>}

      <Button type="submit" color="primary" size="large" block loading={busy}>{mode === 'register' ? '创建账号' : '登录'}</Button>
      <p className="loginSwitch">
        {mode === 'register' ? '已经有账号？' : '还没有账号？'}
        <button type="button" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); clearError() }}>
          {mode === 'register' ? '去登录' : '创建一个'}
        </button>
      </p>
    </form>
  </div>
}