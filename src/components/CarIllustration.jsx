import React from 'react';

export default function CarIllustration({ colorHex = '#1D4ED8', brand = 'BMW', colorName = '' }) {
  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#111827] via-[#0B0F19] to-[#080A0F] overflow-hidden select-none">
      <div
        className="absolute -top-12 w-72 h-40 rounded-full blur-3xl opacity-35"
        style={{ backgroundColor: colorHex }}
      />
      <svg viewBox="0 0 420 180" className="w-[88%] max-w-[360px] drop-shadow-[0_18px_22px_rgba(0,0,0,0.85)] z-10">
        <defs>
          <linearGradient id={`body-${colorHex.replace('#', '')}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={colorHex} />
            <stop offset="65%" stopColor={colorHex} stopOpacity="0.88" />
            <stop offset="100%" stopColor="#090D16" />
          </linearGradient>
          <linearGradient id="glassGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>
        </defs>
        <ellipse cx="210" cy="148" rx="165" ry="12" fill="rgba(0,0,0,0.75)" />
        <path
          d="M42 126 L46 96 C50 86 64 78 96 74 L148 52 C175 44 252 44 304 49 C326 51 346 66 364 84 L382 96 C388 102 388 122 378 128 L345 130 C342 108 324 98 306 98 C288 98 272 108 269 130 L146 130 C143 108 126 98 108 98 C90 98 74 108 71 130 Z"
          fill={`url(#body-${colorHex.replace('#', '')})`}
          stroke="rgba(255,255,255,0.25)"
          strokeWidth="1.5"
        />
        <path
          d="M114 75 L156 56 C180 51 245 51 296 55 C312 57 325 68 336 79 L114 79 Z"
          fill="url(#glassGrad)"
          stroke="rgba(148,163,184,0.35)"
          strokeWidth="1.2"
        />
        <line x1="205" y1="52" x2="202" y2="79" stroke="#0F172A" strokeWidth="5" />
        <line x1="274" y1="53" x2="278" y2="79" stroke="#0F172A" strokeWidth="5" />
        <path d="M88 95 Q210 88 355 96" stroke="rgba(255,255,255,0.32)" strokeWidth="1.5" fill="none" />
        <path d="M358 94 L378 99 L373 105 L354 101 Z" fill="#E0F2FE" />
        <path d="M46 92 L66 90 L64 98 L45 99 Z" fill="#EF4444" />
        {[108, 306].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="126" r="24" fill="#0B0F17" stroke="#334155" strokeWidth="3" />
            <circle cx={cx} cy="126" r="16" fill="#1E293B" stroke="#94A3B8" strokeWidth="1.5" />
            <path d={`M${cx - 9} 118 A11 11 0 0 1 ${cx - 9} 134`} stroke="#009ADA" strokeWidth="4.5" fill="none" strokeLinecap="round" />
            <circle cx={cx} cy="126" r="5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.2" />
          </g>
        ))}
      </svg>
      <div className="mt-1 flex items-center gap-2 text-[11px] uppercase tracking-widest text-slate-400">
        <span className="inline-block w-2.5 h-2.5 rounded-full border border-white/30" style={{ backgroundColor: colorHex }} />
        <span>{brand} • {colorName || 'Silhouette'}</span>
      </div>
    </div>
  );
}
