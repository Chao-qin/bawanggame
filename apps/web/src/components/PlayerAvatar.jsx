/**
 * The eight default avatars. They are drawn, not lettered: a first character looks like a placeholder in a feed, while a
 * small mascot keeps its shape at 28px and follows the theme through its own flat colours.
 */
const TONES = {
  knight: { bg: '#20313f', art: '#cfdde8', accent: '#ff7a59', dark: '#20313f' },
  dino: { bg: '#123a2c', art: '#5fd08a', accent: '#8fe8b0', dark: '#0b241c' },
  joy: { bg: '#3a1f2c', art: '#ffcf5c', accent: '#ff5a5f', dark: '#3a1f2c' },
  pac: { bg: '#1b2440', art: '#ffd84d', accent: '#101a33', dark: '#1b2440' },
  octo: { bg: '#2a1d3f', art: '#b47cf0', accent: '#f6eeff', dark: '#2a1d3f' },
  astro: { bg: '#0f2a35', art: '#f2fbff', accent: '#123a45', dark: '#0f2a35' },
  turtle: { bg: '#1f3320', art: '#8fd35c', accent: '#2f5a2a', dark: '#1f3320' },
  ghost: { bg: '#241a33', art: '#f3ecff', accent: '#b48cff', dark: '#241a33' },
}

export const AVATAR_IDS = Object.keys(TONES)

export const AVATAR_LABELS = {
  knight: '像素勇者',
  dino: '小恐龙',
  joy: '街机摇杆',
  pac: '吃豆',
  octo: '章鱼船长',
  astro: '太空猫',
  turtle: '乌龟',
  ghost: '小幽灵',
}

/** Old profile colours map onto the mascot that shares their mood, so existing players keep an avatar. */
export const LEGACY_AVATARS = {
  teal: 'knight',
  coral: 'joy',
  violet: 'octo',
  lime: 'turtle',
  rose: 'dino',
  amber: 'pac',
}

function Art({ id, art, accent, dark }) {
  switch (id) {
    case 'knight':
      return <>
        <path d="M32 8c5 2 7 7 5 12l-10 0c-2-5 0-10 5-12z" fill={accent} />
        <path d="M18 24h28v12a14 14 0 0 1-28 0z" fill={art} />
        <path d="M23 31h18v5H23z" fill={dark} />
        <path d="M30 31h4v15h-4z" fill={dark} />
      </>
    case 'dino':
      return <>
        <path d="M14 28l-6-4 3 8-6 1 7 5z" fill={accent} />
        <path d="M16 32c0-11 7-18 17-18s17 7 17 18v8c0 5-4 8-9 8H25c-5 0-9-3-9-8z" fill={art} />
        <circle cx="39" cy="26" r="3.2" fill={dark} />
        <path d="M28 42c3 3 7 3 10 0" stroke={dark} strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </>
    case 'joy':
      return <>
        <rect x="29" y="20" width="6" height="26" rx="3" fill={art} />
        <circle cx="32" cy="17" r="8" fill={accent} />
        <path d="M13 44h38v8a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4z" fill={art} opacity=".9" />
        <circle cx="45" cy="40" r="3.4" fill={accent} />
      </>
    case 'pac':
      return <>
        <path d="M32 32 51 24a20 20 0 1 0 0 16z" fill={art} />
        <circle cx="34" cy="23" r="2.8" fill={dark} />
      </>
    case 'octo':
      return <>
        <path d="M14 28a18 18 0 0 1 36 0v12l-6-4-6 4-6-4-6 4-6-4-6 4z" fill={art} />
        <circle cx="25" cy="30" r="4.4" fill={accent} />
        <circle cx="39" cy="30" r="4.4" fill={accent} />
        <circle cx="25" cy="31" r="2" fill={dark} />
        <circle cx="39" cy="31" r="2" fill={dark} />
      </>
    case 'astro':
      return <>
        <circle cx="32" cy="32" r="19" fill={art} />
        <circle cx="32" cy="32" r="14" fill={accent} />
        <path d="M24 36c0-7 3.5-11 8-11s8 4 8 11z" fill={art} />
        <path d="M24 26l3-5 4 5zM40 26l-3-5-4 5z" fill={art} />
        <circle cx="29" cy="33" r="1.9" fill={dark} />
        <circle cx="35" cy="33" r="1.9" fill={dark} />
      </>
    case 'turtle':
      return <>
        <rect x="18" y="42" width="8" height="8" rx="3" fill={art} />
        <rect x="38" y="42" width="8" height="8" rx="3" fill={art} />
        <circle cx="47" cy="27" r="8" fill={art} />
        <circle cx="49" cy="25" r="2" fill={dark} />
        <circle cx="32" cy="34" r="16" fill={accent} />
        <circle cx="32" cy="34" r="10" fill={art} />
      </>
    default:
      return <>
        <path d="M17 48V32a15 15 0 0 1 30 0v16l-5-4-5 4-5-4-5 4-5-4-5 4z" fill={art} />
        <circle cx="26" cy="30" r="3.4" fill={dark} />
        <circle cx="38" cy="30" r="3.4" fill={dark} />
        <circle cx="32" cy="38" r="2.4" fill={accent} />
      </>
  }
}

/** `id` is one of AVATAR_IDS; anything else (an old profile colour) falls back to the knight. */
export function PlayerAvatar({ id = 'knight', size = 36, className = '', label = '' }) {
  const key = TONES[id] ? id : LEGACY_AVATARS[id] || 'knight'
  const tone = TONES[key]
  return <svg className={`playerAvatar ${className}`} width={size} height={size} viewBox="0 0 64 64" role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : 'true'}>
    <rect width="64" height="64" rx="18" fill={tone.bg} />
    <circle cx="32" cy="30" r="26" fill="#ffffff" opacity=".05" />
    <Art id={key} art={tone.art} accent={tone.accent} dark={tone.dark || tone.bg} />
  </svg>
}

export function avatarLabel(id) {
  return AVATAR_LABELS[TONES[id] ? id : LEGACY_AVATARS[id] || 'knight']
}