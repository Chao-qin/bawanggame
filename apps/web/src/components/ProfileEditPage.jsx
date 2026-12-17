import { Button, Toast } from 'antd-mobile'
import { useState } from 'react'
import { copyText } from '../clipboard.js'
import { identityMeta, readIdentity } from '../identity.js'
import { readAccount, updateAccount } from '../account.js'
import { AVATARS, NAME_MAX, normalizeName, readProfile, writeProfile } from '../profile.js'
import { AVATAR_GROUPS, avatarLabel, PlayerAvatar } from './PlayerAvatar.jsx'
import { Text } from './Text.js'
import './settings-page.css'
import '../bplus.css'

/** Edit the player's name and avatar. Saved in this browser (and on the account when registered). */
export function ProfileEditPage({ onBack }) {
  const [saved, setSaved] = useState(readProfile)
  const identity = readIdentity()
  const meta = identityMeta(identity)
  const [name, setName] = useState(saved.name)
  const [avatar, setAvatar] = useState(saved.avatar)
  const [error, setError] = useState('')
  const clean = normalizeName(name)
  const changed = clean !== saved.name || avatar !== saved.avatar
  const submit = (event) => {
    event.preventDefault()
    if (!clean) { setError('昵称不能为空。'); return }
    setError('')
    setSaved(writeProfile({ name: clean, avatar }))
    // The local profile is saved immediately. Logged-in players also sync it; guests keep it on this device and can
    // log in later without losing the edit.
    const account = readAccount()
    if (!account) {
      Toast.show({ content: '已保存在本机；登录后可同步' })
      onBack?.()
      return
    }
    updateAccount({ name: clean, avatar })
      .then(() => Toast.show({ content: '资料已同步' }))
      .catch((why) => Toast.show({ content: why.message }))
      .finally(() => onBack?.())
  }
  return <form className="profileEdit" onSubmit={submit}>
    <aside className="profileEditCard">
      <PlayerAvatar id={avatar} size={96} label={avatarLabel(avatar)} />
      <b className="profileEditName">{clean || saved.name}</b>
      <small className="profileEditSince">{meta.joined} · 本机身份</small>
      <span className="profileEditAvatarName">头像 · {avatarLabel(avatar)}</span>
      <div className="profileEditId">
        <span>本机 ID</span>
        <b>{meta.shortId}</b>
        <button type="button" onClick={async () => {
          try { await copyText(identity.id); Toast.show({ content: '本机 ID 已复制' }) }
          catch { Toast.show({ content: '无法复制' }) }
        }}>复制</button>
      </div>
    </aside>

    <section className="profileEditBody">
      <div className="profileEditSection">
        <label className="profileEditField">
          <span>昵称</span>
          <input value={name} maxLength={NAME_MAX * 2} onChange={(event) => { setName(event.target.value); setError('') }}
            placeholder="最多 12 个字" autoComplete="nickname" aria-invalid={Boolean(error)} />
          <em>{Array.from(clean).length}/{NAME_MAX}</em>
        </label>
        {error && <Text size="meta" tone="danger" role="alert">{error}</Text>}
      </div>

      {AVATAR_GROUPS.map((group) => <div className="profileEditSection" key={group.id}>
        <h2>{group.label}</h2>
        <div className="avatarGrid" role="radiogroup" aria-label={`${group.label}头像`}>
          {group.ids.map((id) => <button key={id} type="button" role="radio" aria-checked={avatar === id}
            aria-label={avatarLabel(id)} title={avatarLabel(id)}
            className={'avatarPick' + (avatar === id ? ' isOn' : '')} onClick={() => setAvatar(id)}>
            <PlayerAvatar id={id} size={44} />
          </button>)}
        </div>
      </div>)}

      <div className="profileEditActions">
        <Button fill="outline" disabled={!changed} onClick={() => { setName(saved.name); setAvatar(saved.avatar); setError('') }}>还原</Button>
        <Button color="primary" type="submit" disabled={!changed || !clean}>保存资料</Button>
      </div>
    </section>
  </form>
}