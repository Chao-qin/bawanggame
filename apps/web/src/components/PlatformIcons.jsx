// Line icons for the five tabs: the Java cup, a 冒泡 bubble, a Flash bolt and the two stores. They share one 24px
// grid, a 1.7px stroke and currentColor so the tab bar reads as a single set (the icon library has no platform marks).
const base = {
  viewBox: '0 0 24 24',
  width: '1em',
  height: '1em',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

const Cup = () => <>
  <path d="M4.8 8.6h10.6v5.1a4.2 4.2 0 0 1-4.2 4.2H9a4.2 4.2 0 0 1-4.2-4.2V8.6Z" />
  <path d="M15.4 10.1h1.5a2.5 2.5 0 0 1 0 5h-1.5" />
  <path d="M8.1 2.9c0 1-.9 1.5-.9 2.6M11.6 2.9c0 1-.9 1.5-.9 2.6" />
</>

const Bolt = () => <path d="M13.3 2.8 6.2 13.3h4.9L10 21.2l7.1-10.4h-4.9l1.1-8Z" />

const Bag = () => <>
  <path d="M4.6 7.9h14.8l-1.1 12.2H5.7L4.6 7.9Z" />
  <path d="M8.9 7.9V6.4a3.1 3.1 0 0 1 6.2 0v1.5" />
</>

export function JavaGameIcon(props) {
  return <svg {...base} {...props}><Cup /></svg>
}

export function BubbleGameIcon(props) {
  return <svg {...base} {...props}>
    <path d="M12 3.9c4.4 0 8 3.1 8 6.9s-3.6 6.9-8 6.9c-.9 0-1.8-.1-2.7-.4L5 18.9l1.2-3.4A6.6 6.6 0 0 1 4 10.8c0-3.8 3.6-6.9 8-6.9Z" />
    <circle cx="9.1" cy="10.5" r=".95" fill="currentColor" stroke="none" />
    <circle cx="12.7" cy="9.3" r=".65" fill="currentColor" stroke="none" />
  </svg>
}

export function FlashGameIcon(props) {
  return <svg {...base} {...props}><Bolt /></svg>
}

export function FlashStoreIcon(props) {
  return <svg {...base} {...props}>
    <Bag />
    <path d="M12.9 10.3 10.5 13.9h2.4l-.8 2.9 2.8-4h-2.3l.3-2.5Z" />
  </svg>
}

export function JavaStoreIcon(props) {
  return <svg {...base} {...props}>
    <Bag />
    <path d="M9.6 11.1h4.3v2.5a2.1 2.1 0 0 1-2.1 2.1 2.1 2.1 0 0 1-2.2-2.1v-2.5Z" />
    <path d="M13.9 11.7h.8a1.2 1.2 0 0 1 0 2.4h-.8" />
  </svg>
}

export function LibretroGameIcon(props) {
  return <svg {...base} {...props}>
    <path d="M7.2 8.4h9.6a4 4 0 0 1 3.9 3.1l.8 4.1a2.2 2.2 0 0 1-3.8 1.9l-1.4-1.4H7.7l-1.4 1.4a2.2 2.2 0 0 1-3.8-1.9l.8-4.1a4 4 0 0 1 3.9-3.1Z" />
    <path d="M8.2 11.4v3.2M6.6 13h3.2" />
    <circle cx="15.9" cy="12.2" r=".8" fill="currentColor" stroke="none" />
    <circle cx="17.7" cy="14" r=".8" fill="currentColor" stroke="none" />
  </svg>
}

export function Html5GameIcon(props) {
  return <svg {...base} {...props}>
    <rect x="3.2" y="4.4" width="17.6" height="15.2" rx="2.6" />
    <path d="m10 9.1 4.8 2.9-4.8 2.9V9.1Z" />
    <path d="M3.6 7.6h16.8" />
  </svg>
}
