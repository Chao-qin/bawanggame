// The brand's drawn parts. geometry.json is their single source: brand/build.py renders every icon from the same paths.
import geometry from './geometry.json'
import './brand.css'

const { mark, wordmark, name } = geometry

/** The wave crown with a controller's face. Decorative: the name next to it is what is read out. */
export function BrandMark({ className = '' }) {
  return <svg className={`brandMark ${className}`} viewBox={`0 0 ${mark.size} ${mark.size}`} aria-hidden="true">
    <path className="brandMarkCrown" fillRule="evenodd" d={mark.crown + mark.dpad + mark.buttonB + mark.buttonA} />
    <path className="brandMarkButton" d={mark.buttonA} />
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
