// Victor supplied logo geometry, inline so it sits on any background with
// no image edge lines: three straight descending bars, smallest greenish.
// First two bars take currentColor, so ink on light, paper on dark.
export const Mark = () => (
  <svg className="mark" viewBox="199 242 736 664" aria-hidden="true" focusable="false">
    <rect x="199" y="242" width="218" height="664" fill="currentColor" />
    <rect x="475" y="326" width="194" height="500" fill="currentColor" />
    <rect x="737" y="416" width="199" height="319" fill="#d9ff58" />
  </svg>
)
