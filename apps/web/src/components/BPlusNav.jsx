import { DownlandOutline, SetOutline } from 'antd-mobile-icons'
import { useLayoutEffect, useRef, useState } from 'react'
import { navShapePath } from './nav-shape.js'

// One drawn set for the five destinations: 24px grid, 1.7 stroke, round caps. The platform ships thin line icons;
// mixing them with the app's own 1.8-stroke shapes made the bar look assembled from two families.
const iconProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
}

function HomeIcon(props) {
  return <svg {...iconProps} {...props}>
    <path d="M4 10.4 12 3.9l8 6.5v9.1a1.6 1.6 0 0 1-1.6 1.6h-3.6v-5.4H9.2v5.4H5.6A1.6 1.6 0 0 1 4 19.5z" />
  </svg>
}

function StoreIcon(props) {
  return <svg {...iconProps} {...props}>
    <path d="M6.5 8.5h11l1.2 11H5.3z" />
    <path d="M9 8.5V6.8a3 3 0 0 1 6 0v1.7" />
    <path d="M9 13.5v3M7.5 15h3" />
    <circle cx="15.2" cy="14.5" r=".7" fill="currentColor" stroke="none" />
    <circle cx="16.8" cy="16" r=".7" fill="currentColor" stroke="none" />
  </svg>
}

/** A gamepad: the library is the games, not another house. */
function GamepadIcon(props) {
  return <svg {...iconProps} {...props}>
    <path d="M8.4 8.2h7.2a5 5 0 0 1 4.9 6l-.6 2.3a2.2 2.2 0 0 1-3.8.9l-1.6-1.7H9.5l-1.6 1.7a2.2 2.2 0 0 1-3.8-.9l-.6-2.3a5 5 0 0 1 4.9-6z" />
    <path d="M8 11.1v3M6.5 12.6h3" />
    <circle cx="15.9" cy="11.9" r=".85" fill="currentColor" stroke="none" />
    <circle cx="17.5" cy="13.4" r=".85" fill="currentColor" stroke="none" />
  </svg>
}

/** The community: one round speech bubble with three dots. */
function CircleIcon(props) {
  return <svg {...iconProps} {...props}>
    <path d="M12 3.9c-4.6 0-8.2 3-8.2 6.9 0 2.2 1.2 4.1 3.1 5.3l-.8 2.9 3.3-1.5c.8.2 1.7.3 2.6.3 4.6 0 8.2-3 8.2-6.9S16.6 3.9 12 3.9z" />
    <circle cx="8.7" cy="10.8" r=".9" fill="currentColor" stroke="none" />
    <circle cx="12" cy="10.8" r=".9" fill="currentColor" stroke="none" />
    <circle cx="15.3" cy="10.8" r=".9" fill="currentColor" stroke="none" />
  </svg>
}

function UserIcon(props) {
  return <svg {...iconProps} {...props}>
    <circle cx="12" cy="8.2" r="3.9" />
    <path d="M4.9 20.3c.7-3.4 3.6-5.5 7.1-5.5s6.4 2.1 7.1 5.5" />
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
  { id: 'discover', label: '游戏商城', Icon: StoreIcon },
  { id: 'library', label: '游戏库', Icon: GamepadIcon },
  { id: 'circle', label: '游戏圈', Icon: CircleIcon },
  { id: 'me', label: '我的', Icon: UserIcon },
]

const EXTRAS = [
  { id: 'saves', label: '存档中心', Icon: SaveIcon },
  { id: 'settings', label: '设置', Icon: SetOutline },
]

export function StoreShortcuts({ onSelect, onInstall }) {
  return <nav className="storeShortcuts" aria-label="常用工具">
    {EXTRAS.map(({ id, label, Icon }) => <button key={id} type="button" onClick={() => onSelect(id)}>
      <Icon aria-hidden="true" />{label}
    </button>)}
    <button type="button" onClick={onInstall}><DownlandOutline aria-hidden="true" />装到桌面</button>
  </nav>
}

/** B+ primary navigation: four destinations, glass bar, one active mint item. */
export function BPlusNav({ active = 'home', onSelect }) {
  const navRef = useRef(null)
  const [width, setWidth] = useState(0)
  // The bar is full-bleed, so the notch path is generated for the real width (before paint).
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return undefined
    const measure = () => setWidth(Math.round(nav.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [])
  return <nav ref={navRef} className="bplusNav" aria-label="主导航">
    {width > 0 && <svg className="bplusNavShape" viewBox={`0 0 ${width} 64`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {/* The cradle is a hole in the bar; this bay keeps the scrolling page from showing through the gap around
          the button (page colour, not content). */}
      <rect className="bplusNavBay" x={width / 2 - 56} y="0" width="112" height="47" />
      <path d={navShapePath(width)} />
    </svg>}
    {ITEMS.map(({ id, label, Icon }) => <button key={id} type="button"
      className={'bplusNavItem' + (active === id ? ' isActive' : '') + (id === 'library' ? ' isCenter' : '')}
      aria-label={label}
      aria-current={active === id ? 'page' : undefined} onClick={() => onSelect?.(id)}>
      {/* The icon sits in its own box so the library can lift its disc above the bar (see bplus.css). */}
      <span className="bplusNavIcon" data-ripple-target={id === 'library' ? '' : undefined}><Icon aria-hidden="true" /></span>
      <span className="bplusNavLabel">{label}</span>
    </button>)}
    <span className="bplusNavGroup" aria-hidden="true">你的</span>
    {EXTRAS.map(({ id, label, Icon }) => <button key={id} type="button" className={"bplusNavItem bplusNavExtra" + (active === id ? ' isActive' : '')} aria-current={active === id ? 'page' : undefined} onClick={() => onSelect?.(id)}>
      <span className="bplusNavIcon"><Icon aria-hidden="true" /></span>
      <span className="bplusNavLabel">{label}</span>
    </button>)}
  </nav>
}
