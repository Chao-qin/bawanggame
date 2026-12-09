import { useContext, useEffect, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { SchemeContext } from './scheme-session.js'
import { SchemeDetailPage, SchemeListPage } from './SchemePanel.jsx'

/**
 * 设置 → 按键方案: the schemes this game can use. The list is the tab's own page; a row opens that scheme's page
 * (what it applies to, its keyboard, and its on-screen and physical key mapping). `active`: the tab is shown; it
 * starts on the list again.
 */
export function InputMappingPanel({ container, active }) {
  const session = useContext(SchemeContext)
  const [openId, setOpenId] = useState(null)
  useEffect(() => { if (!active) setOpenId(null) }, [active])
  // The back key leaves a scheme's page for the list, not the whole sheet.
  useNativeBack(Boolean(openId), () => setOpenId(null), { escape: true })
  // Only the visible tab may show a detail page: an inactive Tabs panel stays mounted, and its detail would keep
  // hiding the sheet's header and tab bar through the :has() rules.
  const shownId = active ? openId : null
  const opened = shownId && session
    ? session.schemes.find((item) => item.id === shownId) || (session.scheme.id === shownId ? session.scheme : null)
    : null
  // A scheme removed behind this page (or a game switch) drops back to the list.
  useEffect(() => { if (openId && !opened) setOpenId(null) }, [openId, opened])
  if (!session) return null
  return opened
    ? <SchemeDetailPage scheme={opened} getContainer={container} pageActive={active && Boolean(shownId)} onBack={() => setOpenId(null)} />
    : <SchemeListPage getContainer={container} onOpen={setOpenId} />
}
