import { Button, Toast } from 'antd-mobile'
import { useState } from 'react'
import { registerAccount } from '../account.js'
import { normalizeUsername, passwordProblem, usernameProblem } from '../auth-validation.js'
import { NAME_MAX, normalizeName, readProfile, writeProfile } from '../profile.js'
import { AVATAR_GROUPS, avatarLabel, PlayerAvatar } from './PlayerAvatar.jsx'
import { BrandMark } from '../brand/Brand.jsx'
import './welcome.css'

const DONE_KEY = 'xiaochao.onboarded.v1'

export function needsOnboarding(storage = globalThis.localStorage) {
  try {
    if (storage?.getItem('xiaochao.account.v1')) return false
    return storage?.getItem(DONE_KEY) !== '1'
  } catch { return false }
}

function finish(storage) {
  try { storage?.setItem(DONE_KEY, '1') } catch {}
}

/** First launch: create the device account (or keep browsing as a guest). Name and avatar are the only questions. */
export function Welcome({ onDone }) {
  const saved = readProfile()
  const [name, setName] = useState(saved.name === '游客玩家' ? '' : saved.name)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [avatar, setAvatar] = useState(saved.avatar)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clean = normalizeName(name)
  const problem = usernameProblem(username) || passwordProblem(password)

  const create = async () => {
    if (!clean || busy) return
    if (problem) { setError(problem); return }
    setBusy(true)
    setError('')
    try {
      await registerAccount({ username: normalizeUsername(username), password, name: clean, avatar })
      writeProfile({ name: clean, avatar })
      Toast.show({ content: '账号已创建' })
      finish()
      setBusy(false)
      onDone?.()
      return
    } catch (why) {
      setError(why?.message || '创建失败，请稍后再试')
      setBusy(false)
    }
  }

  return <div className="welcome" role="dialog" aria-modal="true" aria-label="创建本机账号">
    <div className="welcomeCard">
      <div className="welcomeBrand">
        <BrandMark tile />
        <span><b>小潮霸王</b><small>老游戏，正当潮</small></span>
      </div>
      <h1>给自己起个名字</h1>
      <p className="welcomeLead">昵称和头像会用在游戏圈和存档里。用户名 + 密码用来在换设备时登录同一个账号。</p>

      <label className="welcomeField">
        <span>昵称</span>
        <input value={name} maxLength={NAME_MAX * 2} placeholder="比如：阿潮" autoFocus
          onChange={(event) => setName(event.target.value)} aria-label="昵称" />
        <em>{Array.from(clean).length}/{NAME_MAX}</em>
      </label>

      <label className="welcomeField">
        <span>用户名</span>
        <input value={username} placeholder="字母、数字、下划线，3–20 位" autoComplete="username" autoCapitalize="none" spellCheck={false}
          onChange={(event) => { setUsername(event.target.value); setError('') }} aria-label="用户名" />
      </label>

      <label className="welcomeField">
        <span>密码</span>
        <input type="password" value={password} placeholder="至少 8 位" autoComplete="new-password"
          onChange={(event) => { setPassword(event.target.value); setError('') }} aria-label="密码" />
      </label>

      {error && <p className="welcomeError" role="alert">{error}</p>}

      <div className="welcomeAvatars">
        {AVATAR_GROUPS.map((group) => <div key={group.id}>
          <h2>{group.label}</h2>
          <div className="avatarGrid" role="radiogroup" aria-label={`${group.label}头像`}>
            {group.ids.map((id) => <button key={id} type="button" role="radio" aria-checked={avatar === id}
              aria-label={avatarLabel(id)} title={avatarLabel(id)}
              className={'avatarPick' + (avatar === id ? ' isOn' : '')} onClick={() => setAvatar(id)}>
              <PlayerAvatar id={id} size={42} />
            </button>)}
          </div>
        </div>)}
      </div>

      <div className="welcomeActions">
        <span className="welcomeSkips">
          <button type="button" className="welcomeSkip" onClick={() => { finish(); onDone?.() }}>先逛逛</button>
          <button type="button" className="welcomeSkip" onClick={() => { finish(); onDone?.(); window.location.hash = '#/login' }}>已有账号？去登录</button>
        </span>
        <Button color="primary" size="large" loading={busy} disabled={!clean || Boolean(problem)} onClick={create}>创建账号</Button>
      </div>
    </div>
  </div>
}
