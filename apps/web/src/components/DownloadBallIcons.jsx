// Marks for the floating download ball. One 24px grid, a 2px round stroke and currentColor keep them legible at the
// 18–22px the ball renders them, and let the ball's state colour come from CSS instead of the icon.
const base = {
  viewBox: '0 0 24 24',
  width: '1em',
  height: '1em',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

/** Arrow into a tray: the ball has work queued or is downloading. */
export function DownloadBallIcon(props) {
  return <svg {...base} {...props}>
    <path d="M12 3.6v10" />
    <path d="m7.7 9.5 4.3 4.3 4.3-4.3" />
    <path d="M4.6 16.1v2.2a1.9 1.9 0 0 0 1.9 1.9h11a1.9 1.9 0 0 0 1.9-1.9v-2.2" />
  </svg>
}

/** A download that stopped and needs a tap: paused, interrupted or failed. */
export function DownloadBallAlertIcon(props) {
  return <svg {...base} {...props}>
    <circle cx="12" cy="12" r="8.3" />
    <path d="M12 7.7v5.1" />
    <path d="M12 16.4h.01" />
  </svg>
}

/** Bytes are on the device but not in the library yet: the check says there is nothing left to download. */
export function DownloadBallDoneIcon(props) {
  return <svg {...base} {...props}>
    <circle cx="12" cy="12" r="8.3" />
    <path d="m8.1 12.2 2.6 2.6 5.2-5.4" />
  </svg>
}
