import type { Health } from "../api/types";
import type { Risk } from "../lib/risk";
import { Icon, type IconName } from "./Icon";
import { IconTile } from "./bits";

const CX = 130, CY = 132, R = 100;

/** A point on the half circle. 0 is the left end, 180 the right end. */
function at(deg: number, radius = R) {
  const rad = (Math.PI * (180 - deg)) / 180;
  return [CX + radius * Math.cos(rad), CY - radius * Math.sin(rad)] as const;
}
function arc(from: number, to: number, radius = R) {
  const [x1, y1] = at(from, radius), [x2, y2] = at(to, radius);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Light tick marks every 10 points, so both gauges read like instruments. */
function Ticks() {
  return (
    <g stroke="var(--rule-strong)" strokeWidth="1.5" opacity="0.55">
      {Array.from({ length: 11 }, (_, i) => {
        const [x1, y1] = at(i * 18, R - 20), [x2, y2] = at(i * 18, R - (i % 5 ? 25 : 29));
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
    </g>
  );
}

export const SEGMENT_COLOR = { strategy: "var(--stamp)", legal: "var(--seal)", marketing: "var(--marketing)", governance: "var(--brass)" } as const;

const SEGMENT_ICON: Record<keyof typeof SEGMENT_COLOR, IconName> = { strategy: "target", legal: "scales", marketing: "megaphone", governance: "documents" };

/** One department as a ring that closes as its documents are approved, with its mark in the middle. */
function DeptRing({ segment: s }: { segment: Health["segments"][number] }) {
  const r = 23.5, len = 2 * Math.PI * r, share = s.required ? s.approved / s.required : 0, color = SEGMENT_COLOR[s.key];
  const full = s.approved === s.required;
  return (
    <li className="dept-ring">
      <span className="relative grid size-[60px] shrink-0 place-items-center">
        <svg viewBox="0 0 60 60" className="absolute inset-0 -rotate-90" aria-hidden="true">
          <circle cx="30" cy="30" r={r} fill="none" stroke="var(--wash)" strokeWidth="6" />
          {share > 0 && <circle cx="30" cy="30" r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round"
            strokeDasharray={`${full ? len : Math.max(len * share - 4, 1)} ${len}`} />}
        </svg>
        <span style={{ color }}><Icon name={SEGMENT_ICON[s.key]} size={22} stroke={1.9} /></span>
      </span>
      <span className="min-w-0 text-center">
        <span className="block truncate font-semibold leading-tight">{s.label}</span>
        <span className="mt-0.5 block text-13 text-soft"><b className="font-semibold" style={{ color: full ? color : "var(--ink)" }}>{s.approved} of {s.required}</b> {full ? "approved" : "done"}</span>
      </span>
    </li>
  );
}

const healthWord = (n: number) => (n >= 75 ? "Strong" : n >= 40 ? "Getting there" : n > 0 ? "Early days" : "Not started");

/** Company health: four departments, each fills its own quarter of the arc as its documents are approved. */
export function HealthGauge({ health }: { health: Health }) {
  return (
    <div className="flex flex-1 flex-col">
      <svg viewBox="0 0 260 150" className="mx-auto w-full max-w-80" role="img" aria-label={`Company health ${health.overall} out of 100, ${healthWord(health.overall)}`}>
        <path d={arc(0, 180, R + 13)} fill="none" stroke="var(--rule)" strokeWidth="1" />
        <Ticks />
        {health.segments.map((s, i) => {
          const start = i * 45 + 1.6, end = (i + 1) * 45 - 1.6;
          return (
            <g key={s.key} fill="none" strokeWidth="18">
              <path d={arc(start, end)} stroke="var(--wash)" />
              {s.points > 0 && <path d={arc(start, start + (end - start) * (s.points / 25))} stroke={SEGMENT_COLOR[s.key]} />}
            </g>
          );
        })}
        <text x={CX} y="110" textAnchor="middle" fontSize="48" className="figure" fill="var(--ink)">{health.overall}</text>
        <text x={CX} y="131" textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink-soft)">{healthWord(health.overall)}</text>
      </svg>
      <ul className="dept-rings mt-5" aria-label="Documents approved by department">
        {health.segments.map((s) => <DeptRing key={s.key} segment={s} />)}
      </ul>
    </div>
  );
}

/** One mark per risk factor, in the order lib/risk.ts lists them. */
const FACTOR_ICON: IconName[] = ["scales", "boardroom", "approvals", "history"];

const LEVEL_COLOR = { Low: "var(--seal)", Medium: "var(--brass)", High: "var(--flag)" } as const;
const BANDS = [[0, 60, "var(--seal)"], [60, 120, "var(--brass)"], [120, 180, "var(--flag)"]] as const;

/** Company risk: a thin low, medium and high scale around a thick arc that fills to the score, with a needle. */
export function RiskGauge({ risk }: { risk: Risk }) {
  const deg = (180 * risk.score) / 100;
  const [nx, ny] = at(deg, R - 30);
  const color = LEVEL_COLOR[risk.level];
  return (
    <div>
      <svg viewBox="0 0 260 150" className="mx-auto w-full max-w-80" role="img" aria-label={`Risk ${risk.score} out of 100, ${risk.level.toLowerCase()}`}>
        {BANDS.map(([a, b, c]) => <path key={a} d={arc(a + (a ? 1 : 0), b - (b < 180 ? 1 : 0), R + 14)} fill="none" stroke={c} strokeWidth="5" />)}
        <Ticks />
        <path d={arc(0, 180)} fill="none" stroke="var(--wash)" strokeWidth="18" />
        {risk.score > 0 && <path d={arc(0, deg)} fill="none" stroke={color} strokeWidth="18" />}
        <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx={CX} cy={CY} r="10" fill="var(--ink)" />
        <circle cx={CX} cy={CY} r="4" fill="var(--sheet)" />
        <text x="16" y="148" fontSize="11" fontWeight="600" fill="var(--ink-soft)">Low</text>
        <text x="244" y="148" fontSize="11" fontWeight="600" textAnchor="end" fill="var(--ink-soft)">High</text>
      </svg>
      <p className="-mt-1 flex items-center justify-center gap-2"><span className="figure text-36">{risk.score}</span>
        <span className="rounded-full px-2.5 py-0.5 text-13 font-semibold" style={{ color, background: `color-mix(in srgb, ${color} 13%, var(--sheet))` }}>{risk.level} risk</span></p>
      <ul className="gauge-list mt-4">
        {risk.factors.map((f, i) => {
          const clear = f.points === 0;
          const c = clear ? "var(--seal)" : "var(--flag)";
          return (
            <li key={f.label} className="gauge-row">
              <IconTile name={FACTOR_ICON[i]} size={30} color={c} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-tight">{f.label}</span>
                <span className="block text-13 text-soft">{f.detail}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1.5">
                {clear ? <span className="text-13 font-semibold text-seal">Clear</span>
                  : <span className="text-13"><b className="font-semibold text-flag">+{f.points}</b><span className="text-soft"> of {f.max}</span></span>}
                <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-wash" aria-hidden="true"><span className="block h-full rounded-full bg-flag" style={{ width: `${(f.points / f.max) * 100}%` }} /></span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
