import React, { useId } from 'react';

/**
 * Tap Take Go precision geometric mark:
 * - Compact tote bag (TAKE: pick items from smart shelf)
 * - Contactless RFID/NFC arcs (TAP: seamless entry)
 * - Sculpted emerald forward arrow (GO: walk-out auto-checkout)
 */
export default function BrandLogo({ className = 'w-10 h-10', title = 'Tap Take Go' }) {
  const uid = useId().replace(/:/g, '');
  const bagId = `ttgBag_${uid}`;
  const goId = `ttgGo_${uid}`;
  const tapId = `ttgTap_${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id={bagId} x1="76" y1="168" x2="352" y2="432" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={goId} x1="202" y1="306" x2="438" y2="306" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id={tapId} x1="320" y1="80" x2="442" y2="194" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>

      {/* TAKE: Shopping tote handle */}
      <path
        d="M 164 188 V 156 C 164 118 192 92 224 92 C 256 92 284 118 284 156 V 188"
        stroke="#2563EB"
        strokeWidth="30"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* TAP: Contactless RFID/NFC arcs */}
      <path d="M 332 132 A 54 54 0 0 1 386 186" stroke="#38BDF8" strokeWidth="26" strokeLinecap="round" />
      <path d="M 342 80 A 106 106 0 0 1 438 176" stroke={`url(#${tapId})`} strokeWidth="26" strokeLinecap="round" />

      {/* TAKE: Open-right geometric tote body */}
      <path
        d="M 110 184 H 316 C 330 184 340 195 338 209 L 335 228 C 333 239 324 248 312 248 H 214 C 183 248 158 273 158 304 C 158 335 183 360 214 360 H 308 C 320 360 329 369 327 381 L 324 396 C 320 417 302 432 280 432 H 148 C 122 432 100 412 97 386 L 78 214 C 76 197 91 184 110 184 Z"
        fill={`url(#${bagId})`}
      />

      {/* GO: Seamless emerald-cyan forward motion arrow */}
      <rect x="200" y="286" width="194" height="36" rx="18" fill={`url(#${goId})`} />
      <path
        d="M 352 242 L 426 304 L 352 366"
        stroke="#10B981"
        strokeWidth="36"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
