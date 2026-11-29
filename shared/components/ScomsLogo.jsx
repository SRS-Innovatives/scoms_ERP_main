/**
 * The SCOMS mark — indigo hexagon (one platform of modules) with the "S" and a cyan
 * "smart" dot. Same drawing as branding/scoms-mark.svg and each portal's public/favicon.svg.
 * Inline SVG so every portal shows it without copying an image file.
 */
export function ScomsMark({ className = 'w-9 h-9', title = 'SCOMS' }) {
  return (
    <svg viewBox="0 0 64 64" className={`shrink-0 ${className}`} role="img" aria-label={title}>
      <path d="M32 3 L57 17.5 V46.5 L32 61 L7 46.5 V17.5 Z" fill="#4F46E5" stroke="#4F46E5" strokeWidth="4" strokeLinejoin="round" />
      <path
        d="M41 21 H27 a5.5 5.5 0 0 0 0 11 H37 a5.5 5.5 0 0 1 0 11 H23"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="47.5" cy="21" r="3.2" fill="#22D3EE" />
    </svg>
  );
}

export default ScomsMark;
