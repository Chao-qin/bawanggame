// The brand's drawn parts. geometry.json is their single source: brand/build.py renders every icon from the same paths.
import { useId } from 'react'
import geometry from './geometry.json'
import './brand.css'

const { mark, wordmark, name } = geometry

/** The wave crown with a controller's face. Decorative: the name next to it is what is read out. */
export function BrandMark({ className = '', tile = false }) {
  const gradient = useId().replace(/:/g, '')
  if (!tile) return <svg className={`brandMark ${className}`} viewBox={`0 0 ${mark.size} ${mark.size}`} aria-hidden="true">
    <path className="brandMarkCrown" fillRule="evenodd" d={mark.crown + mark.dpad + mark.buttonB + mark.buttonA} />
    <path className="brandMarkButton" d={mark.buttonA} />
  </svg>
  // The header form: the same crown on the app's tide tile, so the lockup reads as one icon rather than loose shapes.
  const inset = mark.size * (1 - 0.74) / 2
  return <svg className={`brandMark brandMarkTile ${className}`} viewBox={`0 0 ${mark.size} ${mark.size}`} aria-hidden="true">
    <defs>
      <linearGradient id={`brandTile${gradient}`} x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stopColor="#18a98d" />
        <stop offset="1" stopColor="#075a50" />
      </linearGradient>
    </defs>
    <rect width={mark.size} height={mark.size} rx="15" fill={`url(#brandTile${gradient})`} />
    <g transform={`translate(${inset} ${inset}) scale(0.74)`}>
      <path className="brandMarkCrownTile" fillRule="evenodd" d={mark.crown + mark.dpad + mark.buttonB + mark.buttonA} />
      <path className="brandMarkButton" d={mark.buttonA} />
    </g>
  </svg>
}

/** The name as drawn letters, in the current text colour; the water of 「潮」 takes the accent. */
export function BrandWordmark({ className = '' }) {
  return <svg className={`brandWordmark ${className}`} viewBox={wordmark.viewBox} role="img" aria-label={name}>
    {wordmark.glyphs.map(({ d, accent, weight }, index) => <g key={index} strokeWidth={weight}>
      <path d={d} />
      {accent && <path className="brandWordmarkTide" d={accent} />}
    </g>)}
  </svg>
}
