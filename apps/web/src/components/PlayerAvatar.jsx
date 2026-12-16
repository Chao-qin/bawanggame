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
  witch: { bg: '#33204a', art: '#f7e6ff', accent: '#ff8fd0', dark: '#33204a' },
  fox: { bg: '#4a2a18', art: '#ffb066', accent: '#fff2e0', dark: '#4a2a18' },
  bunny: { bg: '#4a2436', art: '#ffe3ef', accent: '#ff9fc4', dark: '#4a2436' },
  fairy: { bg: '#243a2a', art: '#ffe9a8', accent: '#ff9ecb', dark: '#243a2a' },
  star: { bg: '#1f2447', art: '#ffe98a', accent: '#a9b6ff', dark: '#1f2447' },
  mermaid: { bg: '#123a44', art: '#9ff0e4', accent: '#ffc2e2', dark: '#123a44' },
  deer: { bg: '#3a2a1c', art: '#e8c39a', accent: '#fff0d6', dark: '#3a2a1c' },
  angel: { bg: '#3a2c3f', art: '#fff6ea', accent: '#ffd76e', dark: '#3a2c3f' },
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
  witch: '小魔女',
  fox: '小狐狸',
  bunny: '兔兔',
  fairy: '花精灵',
  star: '星星',
  mermaid: '人鱼',
  deer: '小鹿',
  angel: '小天使',
}

/** Two rows in the picker: the mascots and the cute ones. */
export const AVATAR_GROUPS = [
  { id: 'classic', label: '经典', ids: ['knight', 'dino', 'joy', 'pac', 'octo', 'astro', 'turtle', 'ghost'] },
  { id: 'cute', label: '可爱', ids: ['witch', 'fox', 'bunny', 'fairy', 'star', 'mermaid', 'deer', 'angel'] },
]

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
    case 'ghost':
      return <>
        <path d="M17 48V32a15 15 0 0 1 30 0v16l-5-4-5 4-5-4-5 4-5-4-5 4z" fill={art} />
        <circle cx="26" cy="30" r="3.4" fill={dark} />
        <circle cx="38" cy="30" r="3.4" fill={dark} />
        <circle cx="32" cy="38" r="2.4" fill={accent} />
      </>
    case 'witch':
      return <>
        <path d="M14 26h36l-6-4 4-4-10 2-4-12-4 12-10-2 4 4z" fill={art} />
        <rect x="14" y="26" width="36" height="5" rx="2" fill={accent} />
        <circle cx="32" cy="42" r="13" fill={art} opacity=".16" />
        <circle cx="27" cy="41" r="2.2" fill={dark} />
        <circle cx="37" cy="41" r="2.2" fill={dark} />
        <path d="M29 47c2 1.6 4 1.6 6 0" stroke={dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    case 'fox':
      return <>
        <path d="M14 30 12 16l14 8zM50 30l2-14-14 8z" fill={art} />
        <path d="M16 34c0-11 7-18 16-18s16 7 16 18-7 16-16 16-16-5-16-16z" fill={art} />
        <path d="M24 42c2.5-4 5-6 8-6s5.5 2 8 6c-2.5 3-5 4.5-8 4.5S26.5 45 24 42z" fill={accent} />
        <circle cx="25" cy="32" r="2.4" fill={dark} />
        <circle cx="39" cy="32" r="2.4" fill={dark} />
        <circle cx="32" cy="43" r="2.2" fill={dark} />
      </>
    case 'bunny':
      return <>
        <ellipse cx="23" cy="20" rx="5" ry="14" fill={art} />
        <ellipse cx="41" cy="20" rx="5" ry="14" fill={art} />
        <ellipse cx="23" cy="20" rx="2.4" ry="9" fill={accent} opacity=".7" />
        <ellipse cx="41" cy="20" rx="2.4" ry="9" fill={accent} opacity=".7" />
        <circle cx="32" cy="40" r="14" fill={art} />
        <circle cx="27" cy="38" r="2.2" fill={dark} />
        <circle cx="37" cy="38" r="2.2" fill={dark} />
        <path d="M30 45c1.4 1.2 2.6 1.2 4 0" stroke={dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    case 'fairy':
      return <>
        <path d="M32 12c3 6 8 7 8 7s-5 3-5 9c0-6-5-9-5-9s5-1 5-7z" fill={accent} opacity=".85" />
        <circle cx="32" cy="38" r="13" fill={art} />
        <path d="M19 30c4-2 8-1 8-1s-3-4-8-3c-3 .6-4 3-4 4zM45 30c-4-2-8-1-8-1s3-4 8-3c3 .6 4 3 4 4z" fill={accent} />
        <circle cx="27" cy="37" r="2.2" fill={dark} />
        <circle cx="37" cy="37" r="2.2" fill={dark} />
        <path d="M29 44c2 1.8 4 1.8 6 0" stroke={dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    case 'star':
      return <>
        <path d="M32 10l3.2 7.2 8 .8-6 5.4 1.8 7.8L32 27.6l-7 3.6 1.8-7.8-6-5.4 8-.8z" fill={accent} />
        <circle cx="32" cy="42" r="13" fill={art} opacity=".22" />
        <circle cx="32" cy="42" r="13" fill={art} />
        <circle cx="27" cy="41" r="2.2" fill={dark} />
        <circle cx="37" cy="41" r="2.2" fill={dark} />
        <path d="M29 47c2 1.6 4 1.6 6 0" stroke={dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    case 'mermaid':
      return <>
        <path d="M14 36c0-13 8-20 18-20s18 7 18 20c-4-4-6-6-8-12-3 6-7 8-10 8s-7-2-10-8c-2 6-4 8-8 12z" fill={art} />
        <circle cx="32" cy="38" r="12" fill="#ffe4d6" />
        <circle cx="27" cy="37" r="2.2" fill={dark} />
        <circle cx="37" cy="37" r="2.2" fill={dark} />
        <path d="M29 44c2 1.6 4 1.6 6 0" stroke={dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M32 50c6 0 8 4 6 7-2 3-4 2-6 5-2-3-4-2-6-5-2-3 0-7 6-7z" fill={accent} />
      </>
    case 'deer':
      return <>
        <path d="M22 22l-6-10M42 22l6-10M22 22l-1-6M42 22l1-6" stroke={accent} strokeWidth="3" strokeLinecap="round" fill="none" />
        <ellipse cx="18" cy="32" rx="5" ry="8" fill={art} />
        <ellipse cx="46" cy="32" rx="5" ry="8" fill={art} />
        <circle cx="32" cy="38" r="14" fill={art} />
        <circle cx="27" cy="36" r="2.2" fill={dark} />
        <circle cx="37" cy="36" r="2.2" fill={dark} />
        <circle cx="32" cy="44" r="2.6" fill={dark} />
      </>
    default:
      return <>
        <path d="M14 32c6-2 10 0 10 0s-2-8-8-8zM50 32c-6-2-10 0-10 0s2-8 8-8z" fill={accent} opacity=".8" />
        <circle cx="32" cy="14" r="7" fill="none" stroke={accent} strokeWidth="3" />
        <circle cx="32" cy="38" r="13" fill={art} />
        <circle cx="27" cy="37" r="2.2" fill={dark} />
        <circle cx="37" cy="37" r="2.2" fill={dark} />
        <path d="M29 44c2 1.8 4 1.8 6 0" stroke={dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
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