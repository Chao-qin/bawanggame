import { Button, Toast } from 'antd-mobile'
import { useState } from 'react'
import { registerAccount } from '../account.js'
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
  const [avatar, setAvatar] = useState(saved.avatar)
  const [busy, setBusy] = useState(false)
  const clean = normalizeName(name)

  const create = async () => {
    if (!clean || busy) return
    setBusy(true)
    try {
      await registerAccount({ name: clean, avatar })
      writeProfile({ name: clean, avatar })
      Toast.show({ content: '账号已创建' })
    } catch (error) {
      // Offline is not a dead end: the profile still exists locally and can register later.
      writeProfile({ name: clean, avatar })
      Toast.show({ content: error.message })
    } finally {
      finish()
      setBusy(false)
      onDone?.()
    }
  }

  return <div className="welcome" role="dialog" aria-modal="true" aria-label="创建本机账号">
    <div className="welcomeCard">
      <div className="welcomeBrand">
        <BrandMark tile />
        <span><b>小潮霸王</b><small>老游戏，正当潮</small></span>
      </div>
      <h1>给自己起个名字</h1>
      <p className="welcomeLead">头像和昵称会用在游戏圈和存档里。不需要手机号或密码，换设备用同步码。</p>

      <label className="welcomeField">
        <span>昵称</span>
        <input value={name} maxLength={NAME_MAX * 2} placeholder="比如：阿潮" autoFocus
          onChange={(event) => setName(event.target.value)} aria-label="昵称" />
        <em>{Array.from(clean).length}/{NAME_MAX}</em>
      </label>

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
        <button type="button" className="welcomeSkip" onClick={() => { finish(); onDone?.() }}>先逛逛</button>
        <Button color="primary" size="large" loading={busy} disabled={!clean} onClick={create}>创建账号</Button>
      </div>
    </div>
  </div>
}
