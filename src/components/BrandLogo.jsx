import React from 'react';

export default function BrandLogo({ size = 40 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 drop-shadow-[0_0_12px_rgba(56,189,248,0.35)]"
    >
      <defs>
        <linearGradient id="hexGrad" x1="0" y1="0" x2="128" y2="128">
          <stop offset="0%" stopColor="#1E293B" />
          <stop offset="100%" stopColor="#090D16" />
        </linearGradient>
      </defs>
      <polygon
        points="64,6 116,36 116,92 64,122 12,92 12,36"
        fill="url(#hexGrad)"
        stroke="#38BDF8"
        strokeWidth="3.5"
      />
      <circle cx="40" cy="56" r="14" stroke="#E0F2FE" strokeWidth="4" />
      <circle cx="40" cy="56" r="5" fill="#38BDF8" />
      <circle cx="88" cy="56" r="14" stroke="#E0F2FE" strokeWidth="4" />
      <circle cx="88" cy="56" r="5" fill="#38BDF8" />
      <rect x="55" y="48" width="7.5" height="16" rx="3" fill="#080A0F" stroke="#94A3B8" strokeWidth="2" />
      <rect x="65.5" y="48" width="7.5" height="16" rx="3" fill="#080A0F" stroke="#94A3B8" strokeWidth="2" />
      <polygon points="36,88 54,88 50,98 32,98" fill="#009ADA" />
      <polygon points="56,88 74,88 70,98 52,98" fill="#1C3F94" />
      <polygon points="76,88 94,88 90,98 72,98" fill="#E21A2C" />
    </svg>
  );
}
