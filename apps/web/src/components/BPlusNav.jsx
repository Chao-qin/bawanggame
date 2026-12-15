import { AppOutline, CompassOutline, UserOutline } from 'antd-mobile-icons'

function HomeIcon(props) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
  </svg>
}

const ITEMS = [
  { id: 'home', label: '首页', Icon: HomeIcon },
  { id: 'discover', label: '发现', Icon: CompassOutline },
  { id: 'library', label: '游戏库', Icon: AppOutline },
  { id: 'me', label: '我的', Icon: UserOutline },
]

/** B+ primary navigation: four destinations, glass bar, one active mint item. */
export function BPlusNav({ active = 'home', onSelect }) {
  return <nav className="bplusNav" aria-label="主导航">
    {ITEMS.map(({ id, label, Icon }) => <button key={id} type="button" className={'bplusNavItem' + (active === id ? ' isActive' : '')}
      aria-current={active === id ? 'page' : undefined} onClick={() => onSelect?.(id)}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </button>)}
  </nav>
}