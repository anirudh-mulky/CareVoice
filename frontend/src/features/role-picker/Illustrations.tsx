/*
 * Hand-made spot illustrations for the landing page, drawn in the brand palette with a dark ink
 * outline. Decorative only: every one is aria-hidden.
 */

const INK = "#1d2b26";
const GREEN = "#2c5a4b";
const GOLD = "#f0c878";
const CLAY = "#d98b6c";
const SAGE = "#dcebe0";
const CREAM = "#fbf8f2";
const RED = "#dc2626";

type Props = { className?: string };

/** Murugan: an eye after cataract surgery, eye drops on the way, a little red around it. */
export function EyeDropsArt({ className }: Props) {
  return (
    <svg viewBox="0 -24 240 224" className={className} aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="122" cy="118" r="74" fill={CREAM} opacity="0.7" />
      {/* Eye */}
      <path d="M34 126 Q120 52 206 126 Q120 196 34 126 Z" fill="white" stroke={INK} strokeWidth="4" />
      <path d="M58 124 q10 -7 20 -2 M62 134 q8 2 14 8" stroke={RED} strokeWidth="2.5" />
      <path d="M182 122 q-10 -7 -20 -2 M178 133 q-8 2 -14 8" stroke={RED} strokeWidth="2.5" />
      <circle cx="120" cy="126" r="31" fill={GREEN} stroke={INK} strokeWidth="4" />
      <circle cx="120" cy="126" r="13" fill={INK} />
      <circle cx="109" cy="115" r="6" fill="white" />
      {/* Lashes */}
      <path d="M70 96 l-8 -12 M96 82 l-4 -14 M120 78 v-14 M144 82 l4 -14 M170 96 l8 -12" stroke={INK} strokeWidth="4" />
      {/* Dropper bottle */}
      <g transform="rotate(28 176 34)">
        <rect x="158" y="2" width="36" height="44" rx="9" fill={GOLD} stroke={INK} strokeWidth="4" />
        <rect x="166" y="-14" width="20" height="18" rx="5" fill={CLAY} stroke={INK} strokeWidth="4" />
        <path d="M168 46 h16 l-5 16 h-6 Z" fill="white" stroke={INK} strokeWidth="4" />
        <path d="M166 18 h20" stroke={INK} strokeWidth="3" opacity="0.5" />
      </g>
      {/* Drop */}
      <path d="M150 74 q-9 13 0 18 q9 -5 0 -18 Z" fill="#bfe0f5" stroke={INK} strokeWidth="3.5" />
      {/* Alert sparkle */}
      <path d="M40 54 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4 Z" fill={RED} stroke={INK} strokeWidth="3" />
    </svg>
  );
}

/** Sunita: a phone that talks back, a soothing leaf and a plaster for the stitches. */
export function PhoneRemedyArt({ className }: Props) {
  return (
    <svg viewBox="0 0 240 200" className={className} aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="124" cy="104" r="76" fill={CREAM} opacity="0.7" />
      {/* Phone */}
      <rect x="78" y="18" width="96" height="168" rx="20" fill={INK} stroke={INK} strokeWidth="4" />
      <rect x="86" y="32" width="80" height="140" rx="12" fill={CREAM} />
      <rect x="112" y="22" width="28" height="5" rx="2.5" fill="#3a4a44" />
      {/* Her voice note */}
      <rect x="94" y="46" width="64" height="30" rx="12" fill={GREEN} />
      <path
        d="M104 61 v0 M110 56 v10 M116 52 v18 M122 57 v8 M128 54 v14 M134 58 v6 M140 55 v12 M146 60 v2"
        stroke="white"
        strokeWidth="3"
      />
      {/* The doctor's reply */}
      <rect x="94" y="86" width="56" height="22" rx="10" fill={GOLD} />
      <path d="M102 97 h30" stroke={INK} strokeWidth="3" opacity="0.6" />
      <rect x="94" y="116" width="40" height="22" rx="10" fill={SAGE} />
      <path d="M102 127 h18" stroke={INK} strokeWidth="3" opacity="0.5" />
      {/* Leaf */}
      <path d="M186 132 q34 -40 40 -84 q-46 8 -58 46 q-6 22 18 38 Z" fill="#9cc7a8" stroke={INK} strokeWidth="4" />
      <path d="M190 126 q12 -30 30 -70" stroke={INK} strokeWidth="3" />
      {/* Plaster */}
      <g transform="rotate(-24 46 150)">
        <rect x="14" y="136" width="66" height="28" rx="14" fill={CLAY} stroke={INK} strokeWidth="4" />
        <rect x="36" y="136" width="22" height="28" fill="#f3c2ab" stroke={INK} strokeWidth="3" />
        <circle cx="42" cy="145" r="1.8" fill={INK} />
        <circle cx="52" cy="145" r="1.8" fill={INK} />
        <circle cx="42" cy="155" r="1.8" fill={INK} />
        <circle cx="52" cy="155" r="1.8" fill={INK} />
      </g>
    </svg>
  );
}

/** Ramesh: dark glasses for the glare, and the check-up circled on day 6. */
export function CheckupArt({ className }: Props) {
  return (
    <svg viewBox="0 0 240 200" className={className} aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="128" cy="100" r="76" fill={CREAM} opacity="0.7" />
      {/* Calendar */}
      <rect x="112" y="26" width="104" height="112" rx="14" fill="white" stroke={INK} strokeWidth="4" />
      <path d="M112 40 a14 14 0 0 1 14 -14 h76 a14 14 0 0 1 14 14 v20 h-104 Z" fill={CLAY} stroke={INK} strokeWidth="4" />
      <path d="M138 16 v20 M190 16 v20" stroke={INK} strokeWidth="5" />
      <text x="164" y="120" textAnchor="middle" fontFamily="Newsreader, Georgia, serif" fontSize="58" fill={INK}>
        6
      </text>
      <text
        x="164"
        y="80"
        textAnchor="middle"
        fontFamily="system-ui, sans-serif"
        fontSize="12"
        fontWeight="700"
        letterSpacing="2"
        fill={INK}
        opacity="0.6"
      >
        DAY
      </text>
      <ellipse cx="164" cy="102" rx="30" ry="28" stroke={GREEN} strokeWidth="4" strokeDasharray="6 6" />
      {/* Dark glasses */}
      <g transform="rotate(-8 80 148)">
        <path d="M22 140 h116" stroke={INK} strokeWidth="5" />
        <rect x="24" y="134" width="50" height="38" rx="16" fill={INK} stroke={INK} strokeWidth="4" />
        <rect x="88" y="134" width="50" height="38" rx="16" fill={INK} stroke={INK} strokeWidth="4" />
        <path d="M74 146 q7 -8 14 0" stroke={INK} strokeWidth="5" />
        <path d="M34 144 l10 -4 M98 144 l10 -4" stroke="white" strokeWidth="4" opacity="0.7" />
      </g>
      {/* Sparkles */}
      <path d="M40 60 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" fill={GOLD} stroke={INK} strokeWidth="3" />
      <path d="M86 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z" fill={GREEN} stroke={INK} strokeWidth="2.5" />
    </svg>
  );
}
