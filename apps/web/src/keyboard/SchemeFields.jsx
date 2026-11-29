import { useEffect, useRef, useState } from 'react'
import { Segmented } from 'antd-mobile'
import { getScheme, saveScheme } from './schemes.js'
import './schemes.css'

const ORIENTATION_OPTIONS = [{ label: '不限', value: 'any' }, { label: '竖屏', value: 'portrait' }, { label: '横屏', value: 'landscape' }]

export function Field({ label, hint, children }) {
  return <div className="schemeField"><span>{label}</span>{children}{hint && <small>{hint}</small>}</div>
}

/** The scheme's name, saved when the field is left: by focus, or with the page it is on (the phone's back key). */
export function NameField({ scheme, keep }) {
  const [name, setName] = useState(scheme.name)
  useEffect(() => setName(scheme.name), [scheme.id, scheme.name])
  const latest = useRef(null)
  latest.current = () => {
    const current = getScheme(scheme.id)
    if (current && name.trim() && name.trim() !== current.name) return keep(saveScheme({ ...current, name }))
    return false
  }
  useEffect(() => () => { latest.current() }, [])
  return <Field label="名称">
    <input className="schemeInput" aria-label="方案名称" value={name} maxLength={30} onChange={(event) => setName(event.target.value)}
      onBlur={() => { if (!latest.current()) setName(scheme.name) }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
  </Field>
}

export function OrientationField({ scheme, onChange }) {
  return <Field label="横竖屏">
    <Segmented block options={ORIENTATION_OPTIONS} value={scheme.orientation || 'any'} onChange={(value) => onChange(value === 'any' ? null : value)} />
  </Field>
}
