import { AppOutline, CompassOutline, SetOutline, UserOutline } from 'antd-mobile-icons'

function HomeIcon(props) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
  </svg>
}

function CircleIcon(props) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M20 11.5a6.5 6.5 0 0 1-6.5 6.5H9l-4 3 1-4.2A6.5 6.5 0 1 1 20 11.5z" />
    <path d="M9 10h.01M12 12.5h.01M15 10h.01" />
  </svg>
}

function SaveIcon(props) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M5 4h12l2 2v14H5z" />
    <path d="M8 4v6h8V4M8 20v-6h8v6" />
  </svg>
}

const ITEMS = [
  { id: 'home', label: '首页', Icon: HomeIcon },
  { id: 'discover', label: '发现', Icon: CompassOutline },
  { id: 'library', label: '游戏库', Icon: AppOutline },
  { id: 'circle', label: '游戏圈', Icon: CircleIcon },
  { id: 'me', label: '我的', Icon: UserOutline },
]

const EXTRAS = [
  { id: 'saves', label: '存档中心', Icon: SaveIcon },
  { id: 'settings', label: '设置', Icon: SetOutline },
]

/** B+ primary navigation: four destinations, glass bar, one active mint item. */
export function BPlusNav({ active = 'home', onSelect }) {
  return <nav className="bplusNav" aria-label="主导航">
    {ITEMS.map(({ id, label, Icon }) => <button key={id} type="button"
      className={'bplusNavItem' + (active === id ? ' isActive' : '') + (id === 'library' ? ' isCenter' : '')}
      data-ripple={id === 'library' ? 'off' : undefined}
      aria-current={active === id ? 'page' : undefined} onClick={() => onSelect?.(id)}>
      {/* The icon sits in its own box so the library can lift its disc above the bar (see bplus.css). */}
      <span className="bplusNavIcon"><Icon aria-hidden="true" /></span>
      <span className="bplusNavLabel">{label}</span>
    </button>)}
    <span className="bplusNavGroup" aria-hidden="true">你的</span>
    {EXTRAS.map(({ id, label, Icon }) => <button key={id} type="button" className={"bplusNavItem bplusNavExtra" + (active === id ? ' isActive' : '')} aria-current={active === id ? 'page' : undefined} onClick={() => onSelect?.(id)}>
      <span className="bplusNavIcon"><Icon aria-hidden="true" /></span>
      <span className="bplusNavLabel">{label}</span>
    </button>)}
  </nav>
}