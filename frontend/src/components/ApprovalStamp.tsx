import { useId } from "react";
import { formatDate } from "../lib/format";

/** Violet rubber-stamp impression. Set `landing` only when the founder has just pressed Approve. */
export function ApprovalStamp({ date, founder, landing = false, width = 210 }: {
  date: string; founder: string; landing?: boolean; width?: number;
}) {
  const id = useId();
  return (
    <svg
      className={`impression ${landing ? "landing" : ""}`} width={width} viewBox="0 0 240 112" role="img"
      aria-label={`Approved by ${founder} on ${formatDate(date)}`}
    >
      <defs>
        {/* Uneven ink: wobble the edges, then wear small gaps into the impression. */}
        <filter id={id} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="wobble" />
          <feDisplacementMap in="SourceGraphic" in2="wobble" scale="2.6" result="edge" />
          <feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="3" seed="9" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 4.9" result="wear" />
          <feComposite in="edge" in2="wear" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id})`} fill="none" stroke="currentColor" fontFamily="var(--font-ui)" textAnchor="middle">
        <rect x="5" y="5" width="230" height="102" rx="9" strokeWidth="5" />
        <rect x="13" y="13" width="214" height="86" rx="4" strokeWidth="1.6" />
        <text x="120" y="60" fontSize="44" fontWeight="700" fill="currentColor" stroke="none" letterSpacing="-0.5">Approved</text>
        <path d="M26 70h188" strokeWidth="1.6" />
      </g>
      {/* The name and date skip the wear, so they are always readable. */}
      <text x="120" y="89" textAnchor="middle" fontFamily="var(--font-ui)" fontSize="15" fontWeight="600" fill="currentColor">
        {founder.slice(0, 14)}, {formatDate(date)}
      </text>
    </svg>
  );
}
