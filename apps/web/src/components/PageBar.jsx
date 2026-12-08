import { Button } from 'antd-mobile'
import { LeftOutline } from 'antd-mobile-icons'
import './page-bar.css'

/**
 * One page header for both the lobby's sub pages and the runtime sheet's own pages: same height, title size and
 * baseline, so a page opened over a game does not look like a different product. `align="start"` puts the back
 * label and the title on the left (the runtime's 按键方案 page); the default centres the title.
 */
export function PageBar({ title, onBack, actions, backLabel, align = 'center' }) {
  return <header className="uiPageBar" data-align={align}>
    <Button className={'subPageBack' + (backLabel ? ' subPageBackLabeled' : '')} fill="none" onClick={onBack} aria-label="返回">
      <LeftOutline aria-hidden="true" />
      {backLabel && <span className="subPageBackText">{backLabel}</span>}
    </Button>
    <h1 className="subPageTitle">{title}</h1>
    <div className="subPageActions">{actions}</div>
  </header>
}
