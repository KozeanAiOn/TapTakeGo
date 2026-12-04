import React, { useId } from 'react';

/**
 * Tap Take Go brand icon:
 * - Contactless arcs (TAP: RFID entry)
 * - Minimalist smart bag (TAKE: pick items from shelf)
 * - Dynamic forward arrow (GO: seamless walk-out checkout)
 */
export default function BrandLogo({ className = 'w-10 h-10', title = 'Tap Take Go' }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `ttgBg_${uid}`;
  const glowId = `ttgGlow_${uid}`;
  const bagId = `ttgBag_${uid}`;
  const goId = `ttgGo_${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      fill="none"
      className={className}
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="6" x2="92" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <radialGradient id={glowId} cx="82%" cy="18%" r="55%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={bagId} x1="22" y1="38" x2="68" y2="84" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0E7FF" />
        </linearGradient>
        <linearGradient id={goId} x1="31" y1="61" x2="78" y2="61" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="55%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
      </defs>

      {/* Modern Squircle Container */}
      <rect x="2" y="2" width="96" height="96" rx="24" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="96" height="96" rx="24" fill={`url(#${glowId})`} />
      <rect x="3" y="3" width="94" height="94" rx="23" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* TAP: Contactless RFID/NFC Waves */}
      <path d="M 65 25 A 10 10 0 0 1 75 35" stroke="#67E8F9" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M 67 15.5 A 19 19 0 0 1 84.5 33" stroke="#34D399" strokeWidth="4.2" strokeLinecap="round" />

      {/* TAKE: Smart Shopping Bag */}
      <path
        d="M 33 41 V 34 C 33 26.8 38.4 21.5 45 21.5 C 51.6 21.5 57 26.8 57 34 V 41"
        stroke="#FFFFFF"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 24.5 41 H 65.5 C 68.5 41 70.6 43.7 70 46.7 L 66 74.5 C 65.3 79.1 61.4 82.5 56.8 82.5 H 33.2 C 28.6 82.5 24.7 79.1 24 74.5 L 20 46.7 C 19.4 43.7 21.5 41 24.5 41 Z"
        fill={`url(#${bagId})`}
      />

      {/* GO: Seamless Forward Motion Arrow */}
      <rect x="31" y="57.2" width="44" height="7.6" rx="3.8" fill={`url(#${goId})`} />
      <path d="M 63 49.5 L 77.5 61 L 63 72.5" stroke="#34D399" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M 63 49.5 L 77.5 61 L 63 72.5" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
