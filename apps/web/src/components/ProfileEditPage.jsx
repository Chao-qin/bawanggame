import { Button } from 'antd-mobile'
import { useState } from 'react'
import { AVATARS, NAME_MAX, normalizeName, readProfile, writeProfile } from '../profile.js'
import { PlayerAvatar } from './PlayerAvatar.jsx'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'
import '../bplus.css'

/** Edit the local player's name and colour. Saved in this browser only; nothing is sent anywhere. */
export function ProfileEditPage({ onBack }) {
  const [saved, setSaved] = useState(readProfile)
  const [name, setName] = useState(saved.name)
  const [avatar, setAvatar] = useState(saved.avatar)
  const [error, setError] = useState('')
  const clean = normalizeName(name)
  const submit = (event) => {
    event.preventDefault()
    if (!clean) { setError('昵称不能为空。'); return }
    setError('')
    setSaved(writeProfile({ name: clean, avatar }))
    onBack?.()
  }
  return <form className="settingsPage" onSubmit={submit}>
    <SurfaceCard padding="md">
      <Text as="h2" size="heading">本机玩家</Text>
      <Text size="meta" tone="muted">昵称和头像只保存在这台设备，不上传、不影响存档。</Text>
      <div className="profileEditPreview">
        <PlayerAvatar id={avatar} size={58} className="profileEditAvatar" />
        <span><b>{clean || saved.name}</b><small>{clean === saved.name && avatar === saved.avatar ? '当前资料' : '未保存的修改'}</small></span>
      </div>
      <label className="profileEditField">
        <span>昵称</span>
        <input value={name} maxLength={NAME_MAX * 2} onChange={(event) => { setName(event.target.value); setError('') }}
          placeholder="最多 12 个字" autoComplete="nickname" aria-invalid={Boolean(error)} />
        <small>{Array.from(clean).length}/{NAME_MAX}</small>
      </label>
      {error && <Text size="meta" tone="danger" role="alert">{error}</Text>}
      <div className="avatarGrid" role="radiogroup" aria-label="头像">
        {AVATARS.map(({ id, label }) => <button key={id} type="button" role="radio" aria-checked={avatar === id}
          aria-label={label} title={label} className={'avatarPick' + (avatar === id ? ' isOn' : '')}
          onClick={() => setAvatar(id)}>
          <PlayerAvatar id={id} size={48} />
        </button>)}
      </div>
    </SurfaceCard>
    <div className="profileEditActions">
      <Button fill="outline" onClick={() => { setName(saved.name); setAvatar(saved.avatar); setError('') }}>还原</Button>
      <Button color="primary" type="submit">保存资料</Button>
    </div>
  </form>
}