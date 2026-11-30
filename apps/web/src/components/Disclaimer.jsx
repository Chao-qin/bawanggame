import { useEffect, useRef, useState } from 'react'
import { Button, Toast } from 'antd-mobile'
import { Sheet } from './Sheet.jsx'
import './disclaimer.css'

export const CONTACT_EMAIL = '1974569976@qq.com'

/** Under every list of the lobby: one quiet line, and behind it where the games come from and whom to write to. */
export function Disclaimer({ active }) {
  const [open, setOpen] = useState(false)
  const email = useRef(null)
  // Leaving the lobby closes it: coming back must not find it open.
  useEffect(() => { if (!active) setOpen(false) }, [active])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL)
      Toast.show({ content: '邮箱已复制' })
    } catch {
      // Not allowed here: the address is selected, to be copied by hand.
      email.current?.focus()
      email.current?.select()
      Toast.show({ content: '邮箱已选中，请长按复制' })
    }
  }
  const close = () => setOpen(false)
  return <footer className="disclaimer">
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>资源来源于网络，侵权请联系站长 · <u>免责声明</u></button>
    <Sheet open={open && active} label="免责声明" onClose={close}>
      <header className="sheetHead"><strong>免责声明</strong><Button size="small" fill="none" onClick={close}>关闭</Button></header>
      <div className="disclaimerText">
        <p>本站的游戏、图片等资源来源于网络，版权归原作者或权利人所有。</p>
        <p>如果其中的内容侵犯了你的权益，请发邮件联系站长，写明游戏名称和权利说明，核实后会屏蔽或删除。</p>
        <label>站长邮箱<span><input ref={email} readOnly aria-label="站长邮箱" value={CONTACT_EMAIL} /><Button fill="outline" onClick={copy}>复制</Button></span></label>
      </div>
    </Sheet>
  </footer>
}
