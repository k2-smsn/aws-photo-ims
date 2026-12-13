// BRAND ARTWORK
// The mark and the scenery are inline SVG, so they need no image files, stay sharp at any size and load with the
// page. Both are decoration and hidden from screen readers; the business name next to the mark is the label.

// A sun setting behind two snowy peaks.
export function MountainMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="mark-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7766b8" />
          <stop offset="0.6" stopColor="#c2553f" />
          <stop offset="1" stopColor="#f9bf7d" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#mark-sky)" />
      <circle cx="21" cy="15" r="4.5" fill="#fff4e6" opacity="0.95" />
      <path d="M3 27 L12 13 L16.5 19.5 L19.5 16 L29 27 Z" fill="#f7f9fb" />
      <path d="M12 13 L14.4 16.7 L12.9 16 L11.3 17.4 L10.2 15.8 Z" fill="#cdd5df" />
    </svg>
  );
}

// A wide sunset over layered snowy ranges, used as the backdrop of the home page hero.
export function AlpenglowScene({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 1200 520" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d6d0ef" />
          <stop offset="0.45" stopColor="#f6cbbd" />
          <stop offset="0.8" stopColor="#fcd9b0" />
          <stop offset="1" stopColor="#fff8ef" />
        </linearGradient>
        <radialGradient id="scene-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff8ef" />
          <stop offset="0.55" stopColor="#fcd9b0" stopOpacity="0.9" />
          <stop offset="1" stopColor="#f9bf7d" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="scene-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b8aee2" />
          <stop offset="1" stopColor="#d6d0ef" />
        </linearGradient>
        <linearGradient id="scene-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eef2f6" />
          <stop offset="1" stopColor="#cdd5df" />
        </linearGradient>
        <linearGradient id="scene-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eef2f6" />
        </linearGradient>
      </defs>
      <rect width="1200" height="520" fill="url(#scene-sky)" />
      <circle cx="820" cy="300" r="190" fill="url(#scene-sun)" />
      <circle cx="820" cy="300" r="62" fill="#fff4e6" opacity="0.9" />
      <g transform="translate(0 70)">
        <path
          d="M0 330 L120 250 L210 300 L330 190 L450 290 L560 230 L690 320 L800 240 L930 310 L1050 220 L1200 300 L1200 520 L0 520 Z"
          fill="url(#scene-far)"
          opacity="0.85"
        />
        <path
          d="M0 390 L150 300 L240 350 L380 250 L470 320 L520 300 L640 380 L760 290 L880 360 L990 280 L1100 340 L1200 310 L1200 520 L0 520 Z"
          fill="url(#scene-mid)"
        />
        <path
          d="M380 250 L415 275 L400 278 L392 292 L372 280 L352 290 L348 271 Z M760 290 L792 314 L776 316 L768 330 L752 318 L734 326 L732 309 Z M990 280 L1018 300 L1004 303 L996 315 L982 305 L966 312 L966 297 Z"
          fill="#ffffff"
          opacity="0.9"
        />
        <path
          d="M0 450 L110 400 L230 430 L360 370 L500 440 L620 400 L760 450 L900 395 L1040 440 L1200 400 L1200 520 L0 520 Z"
          fill="url(#scene-near)"
        />
      </g>
    </svg>
  );
}
