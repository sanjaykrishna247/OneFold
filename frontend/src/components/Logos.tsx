import type { ReactElement } from "react";

/** Hand-drawn logos for the sample company. */
const ART: Record<string, ReactElement> = {
  ear: (
    <g>
      <path d="M100 176V62" stroke="#35613C" strokeWidth="6" strokeLinecap="round" />
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i} fill={i % 2 ? "#D99A1C" : "#35613C"}>
          <ellipse cx={82 - i * 0.5} cy={130 - i * 21} rx="9" ry="16" transform={`rotate(-32 ${82 - i * 0.5} ${130 - i * 21})`} />
          <ellipse cx={118 + i * 0.5} cy={130 - i * 21} rx="9" ry="16" transform={`rotate(32 ${118 + i * 0.5} ${130 - i * 21})`} />
        </g>
      ))}
      <ellipse cx="100" cy="28" rx="9" ry="17" fill="#D99A1C" />
      <path d="M58 176a42 20 0 0 1 84 0z" fill="#5A3420" />
    </g>
  ),
  kolam: (
    <g>
      <circle cx="100" cy="100" r="88" fill="#5A3420" />
      {/* Two looped squares drawn in one line around a ring of dots. */}
      <g fill="none" stroke="#EFE3C4" strokeWidth="5.5">
        <rect x="58" y="58" width="84" height="84" rx="14" />
        <rect x="58" y="58" width="84" height="84" rx="14" transform="rotate(45 100 100)" />
      </g>
      <g fill="#D99A1C">
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return <circle key={i} cx={100 + 25 * Math.cos(a)} cy={100 + 25 * Math.sin(a)} r="5" />;
        })}
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          return <circle key={i} cx={100 + 68 * Math.cos(a)} cy={100 + 68 * Math.sin(a)} r="5" />;
        })}
        <circle cx="100" cy="100" r="8" />
      </g>
    </g>
  ),
  tin: (
    <g>
      <path d="M22 82v66c0 20 35 34 78 34s78-14 78-34V82z" fill="#35613C" />
      <ellipse cx="100" cy="80" rx="78" ry="54" fill="#D99A1C" />
      <path d="M100 80c5-6 15-2 14 6-2 11-22 11-28 2-8-13 4-28 20-27 23 1 34 19 24 33-12 17-50 17-62-2-13-22 8-45 38-44 18 1 33 8 40 20" fill="none" stroke="#5A3420" strokeWidth="7.5" strokeLinecap="round" />
    </g>
  ),
};

/** Small repeatable random source, so the same id always draws the same logo. */
function randomFrom(text: string) {
  let seed = [...text].reduce((n, ch) => Math.imul(n ^ ch.charCodeAt(0), 16777619), 2166136261);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHAPES = [
  <circle cx="100" cy="100" r="86" />,
  <rect x="16" y="16" width="168" height="168" rx="38" />,
  <path d="M14 100A86 86 0 0 1 100 14h86v86a86 86 0 0 1-86 86H14z" />,
  <path d="m100 8 80 46v92l-80 46-80-46V54z" />,
];

/** Draws a logo from its id, "kind:seed:letter", in the founder's brand colours. */
function drawn(id: string, colors: string[]): ReactElement {
  const [kind, , letter] = id.split(":");
  const random = randomFrom(id);
  const [main, accent, dark, light] = colors;
  if (kind === "letter") {
    const solid = random() < 0.6 ? main : dark;
    return (
      <g>
        <g fill={solid}>{SHAPES[Math.floor(random() * SHAPES.length)]}</g>
        <text x="100" y="140" textAnchor="middle" fontFamily="'Familjen Grotesk Variable', Arial, sans-serif" fontWeight="700" fontSize="118" fill={light}>{letter}</text>
        <circle cx={random() < 0.5 ? 150 : 52} cy={random() < 0.5 ? 50 : 152} r="13" fill={accent} />
      </g>
    );
  }
  if (kind === "bloom") {
    const petals = 5 + Math.floor(random() * 6);
    const wide = (random() * 10 + 120 / petals).toFixed(1);
    const ring = (fill: string, distance: number, length: number, turn: number) =>
      Array.from({ length: petals }, (_, i) => <ellipse key={`${fill}${i}`} cx="100" cy={100 - distance} rx={wide} ry={length} fill={fill} transform={`rotate(${(360 / petals) * (i + turn)} 100 100)`} />);
    return <g>{ring(main, 56, 34, 0)}{ring(accent, 34, 22, 0.5)}<circle cx="100" cy="100" r={14 + random() * 8} fill={dark} /></g>;
  }
  const tiles = Array.from({ length: 9 }, (_, i) => {
    const x = 16 + (i % 3) * 56, y = 16 + Math.floor(i / 3) * 56;
    const color = [main, accent, dark][Math.floor(random() * 3)];
    const quarter = random() < 0.7;
    return <path key={i} fill={color} transform={`translate(${x} ${y}) rotate(${Math.floor(random() * 4) * 90} 28 28)`} d={quarter ? "M0 0h56A56 56 0 0 1 0 56z" : "M0 0h56v56H0z"} />;
  });
  return <g>{tiles}</g>;
}

import type { LogoImage } from "../api/types";

export function Logo({ image, colors, size, alt }: { image: LogoImage; colors: string[]; size?: number | string; alt?: string }) {
  const label = alt ?? `Logo option: ${image.prompt}`;
  if (image.url) return <img src={image.url} alt={label} width={typeof size === "number" ? size : undefined} className="aspect-square max-w-full rounded-[4px] object-cover" style={{ width: size ?? 160 }} />;
  const id = image.drawn_id ?? "letter:1:S";
  return <svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label={label} width={size ?? 160} viewBox="0 0 200 200" className="max-w-full">{ART[id] ?? drawn(id, colors)}</svg>;
}
