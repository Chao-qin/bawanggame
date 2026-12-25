import { Button } from 'antd-mobile'
import { useEffect, useRef } from 'react'
import { BrandMark } from '../brand/Brand.jsx'
import { keepTab } from './Sheet.jsx'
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

export function Welcome({ onDone, onAccount }) {
  const card = useRef(null)
  useEffect(() => { card.current?.focus({ preventScroll: true }) }, [])
  const choose = (mode) => {
    finish()
    if (mode) onAccount(mode)
    else onDone()
  }
  return <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); choose(); return }
    keepTab(event, card.current)
  }}>
    <div className="welcomeCard welcomeChoiceCard" ref={card} tabIndex={-1}>
      <div className="welcomeBrand"><BrandMark tile /><b>小潮霸王</b></div>
      <h1 id="welcome-title">欢迎回来</h1>
      <p className="welcomeLead">用账号找回你的玩家资料，也可以先在这台设备上玩。</p>
      <div className="welcomeChoices">
        <Button color="primary" block onClick={() => choose('login')}>登录</Button>
        <Button fill="outline" block onClick={() => choose('register')}>创建账号</Button>
        <button type="button" className="welcomeSkip" onClick={() => choose()}>先逛逛</button>
      </div>
    </div>
  </div>
}
