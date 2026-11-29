/** The app's mark: a handheld console with its screen, direction pad and buttons. */
export function BrandMark() {
  return <svg className="brandMark" viewBox="0 0 36 36" aria-hidden="true">
    <rect className="brandMarkBody" x="2" y="2" width="32" height="32" rx="9" />
    <rect className="brandMarkScreen" x="8" y="7" width="20" height="11" rx="2.5" />
    <path className="brandMarkKeys" d="M11 20.5h3v3h3v3h-3v3h-3v-3H8v-3h3zM22.5 27.5a2.2 2.2 0 1 0 .01 0zM26.5 22a2.2 2.2 0 1 0 .01 0z" />
  </svg>
}
