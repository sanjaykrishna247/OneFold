import type { AgentKey } from "../../api/types";
import { SEATS, seatName } from "../../lib/boardroom";
import { Seal } from "../bits";

type Desk = { filed: number; waiting: number };
type Side = "top" | "bottom" | "end" | "head";

const W = 1000;
const H = 430;
/** The table: a long rounded top from x 150 to 850. */
const TABLE = { x: 150, y: 118, w: 700, h: 194 };
const MID = TABLE.y + TABLE.h / 2;

/** Each seat: the chair outside the table, and the name block and paper stack on the table edge in front of it.
 * Clockwise from the founder's right, so the CEO sits at the founder's right hand. */
const PLACE: Record<string, { x: number; y: number; side: Side; plate: [number, number]; stack: [number, number] }> = {
  founder: { x: 66, y: MID, side: "head", plate: [214, MID], stack: [318, MID] },
  ceo: { x: 300, y: 366, side: "bottom", plate: [300, 284], stack: [384, 280] },
  strategy: { x: 500, y: 366, side: "bottom", plate: [500, 284], stack: [584, 280] },
  compliance: { x: 700, y: 366, side: "bottom", plate: [700, 284], stack: [784, 280] },
  marketing: { x: 934, y: MID, side: "end", plate: [774, MID], stack: [672, MID] },
  pitch: { x: 700, y: 64, side: "top", plate: [700, 146], stack: [784, 150] },
  customer_panel: { x: 500, y: 64, side: "top", plate: [500, 146], stack: [584, 150] },
  investor_panel: { x: 300, y: 64, side: "top", plate: [300, 146], stack: [384, 150] },
};
/** Chairs are drawn with the table above them, then turned to face it. */
const TURN: Record<Side, number> = { bottom: 0, top: 180, end: -90, head: 90 };
const pct = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

interface Props {
  founder: string;
  company: string;
  desks: Map<AgentKey, Desk>;
  speaking: AgentKey | null;
  onPick: (agent: AgentKey) => void;
}

function deskWords(name: string, desk?: Desk) {
  if (!desk?.filed) return `Ask ${name}. Nothing filed yet.`;
  const waiting = desk.waiting ? `, ${desk.waiting} waiting for you` : "";
  return `Ask ${name}. ${desk.filed} ${desk.filed === 1 ? "document" : "documents"} filed${waiting}.`;
}

/** An office chair from above: seat, curved backrest, two armrests. The chair at the head is larger. */
function Chair({ side, head = false }: { side: Side; head?: boolean }) {
  const s = head ? 1.18 : 1;
  return (
    <g transform={`rotate(${TURN[side]}) scale(${s})`}>
      <ellipse cx={0} cy={8} rx={40} ry={34} className="chair-shadow" />
      <rect x={-36} y={-16} width={9} height={34} rx={4.5} className="chair-arm" />
      <rect x={27} y={-16} width={9} height={34} rx={4.5} className="chair-arm" />
      <rect x={-27} y={-26} width={54} height={50} rx={14} className="chair-seat" />
      <path d="M-33 20 Q0 36 33 20 L33 30 Q0 48 -33 30 Z" className={head ? "chair-back is-head" : "chair-back"} />
    </g>
  );
}

function PaperStack({ desk, x, y }: { desk: Desk; x: number; y: number }) {
  const sheets = Math.min(desk.filed, 3);
  const top = sheets - 1;
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <rect x={-21} y={-15} width={42} height={32} rx={2} className="paper-shadow" />
      {Array.from({ length: sheets }, (_, i) => (
        <g key={i} transform={`translate(${i * 1.5} ${-i * 2.6}) rotate(${[-5, 4, -1.5][i]})`}>
          <rect x={-18} y={-13} width={36} height={27} rx={1.5} className="paper-sheet" />
          {i === top && <><path d="M-12 -6h17M-12 -1h24M-12 4h20" className="paper-lines" /></>}
        </g>
      ))}
      <g transform={`translate(${top * 1.5} ${-top * 2.6})`}>
        <circle cx={0} cy={1} r={9.5} className="paper-badge" />
        <text x={0} y={5.5} textAnchor="middle" className="paper-count">{desk.filed}</text>
        {desk.waiting > 0 && <circle cx={17} cy={-12} r={6} className="paper-waiting" />}
      </g>
    </g>
  );
}

/** The company file lying in front of the chair. */
function CompanyFile({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(-6)`} aria-hidden="true">
      <rect x={-27} y={-17} width={54} height={36} rx={3} className="paper-shadow" />
      <path d="M-26 -14a3 3 0 0 1 3-3h14l4 4h28a3 3 0 0 1 3 3v26a3 3 0 0 1-3 3h-46a3 3 0 0 1-3-3z" className="file-folder" />
      <rect x={-18} y={-6} width={36} height={9} rx={1} className="file-label" />
    </g>
  );
}

function TableTop({ company }: { company: string }) {
  const { x, y, w, h } = TABLE;
  const r = h / 2;
  return (
    <g>
      <rect x={x} y={y + 16} width={w} height={h} rx={r} className="table-shadow" filter="url(#bt-blur)" />
      <rect x={x} y={y} width={w} height={h} rx={r} fill="url(#bt-wood)" />
      <rect x={x} y={y} width={w} height={h} rx={r} filter="url(#bt-grain)" className="table-grain" />
      <rect x={x} y={y} width={w} height={h} rx={r} fill="url(#bt-sheen)" />
      <rect x={x + 1.5} y={y + 1.5} width={w - 3} height={h - 3} rx={r - 1.5} className="table-edge" />
      {/* Leather inlay with stitching, inside the places where the papers sit */}
      <rect x={x + 120} y={y + 62} width={w - 240} height={h - 124} rx={(h - 124) / 2} className="table-inlay" />
      <rect x={x + 125} y={y + 67} width={w - 250} height={h - 134} rx={(h - 134) / 2} className="table-stitch" />
      <g transform={`translate(${W / 2} ${MID})`}>
        <rect x={-118} y={-17} width={236} height={34} rx={3} className="plaque" />
        <rect x={-114} y={-13} width={228} height={26} rx={2} className="plaque-line" />
        <text y={6} textAnchor="middle" className="plaque-text">{company.length > 26 ? `${company.slice(0, 25)}…` : company}</text>
      </g>
    </g>
  );
}

/** The boardroom table seen from above: the founder chairs it, the seven department heads sit round it.
 * Seats are real buttons laid over the drawing, so they take keyboard focus and read out their names. */
export function BoardTable({ founder, company, desks, speaking, onPick }: Props) {
  const lit = speaking ? PLACE[speaking] : undefined;
  const dim = (agent: string) => (speaking && speaking !== agent && agent !== "founder" ? "is-dim" : "");
  return (
    <div className={`board-room ${speaking ? "has-speaker" : ""}`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="board-svg" aria-hidden="true">
        <defs>
          <linearGradient id="bt-wood" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "color-mix(in srgb, var(--folder) 80%, var(--brass))" }} />
            <stop offset="0.5" style={{ stopColor: "var(--folder)" }} />
            <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--folder) 78%, black)" }} />
          </linearGradient>
          <linearGradient id="bt-sheen" x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" style={{ stopColor: "white", stopOpacity: 0.13 }} />
            <stop offset="0.32" style={{ stopColor: "white", stopOpacity: 0.02 }} />
            <stop offset="1" style={{ stopColor: "white", stopOpacity: 0 }} />
          </linearGradient>
          <radialGradient id="bt-light">
            <stop offset="0" style={{ stopColor: "var(--stamp)", stopOpacity: 0.34 }} />
            <stop offset="1" style={{ stopColor: "var(--stamp)", stopOpacity: 0 }} />
          </radialGradient>
          <filter id="bt-blur" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="16" /></filter>
          {/* Long, stretched noise reads as wood grain running the length of the table */}
          <filter id="bt-grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.0035 0.11" numOctaves="3" seed="7" />
            <feColorMatrix values="0 0 0 0 1  0 0 0 0 0.92  0 0 0 0 0.8  0 0 0 0.55 -0.18" />
            <feComposite in2="SourceGraphic" operator="in" />
          </filter>
        </defs>

        <rect x={16} y={10} width={W - 32} height={H - 20} rx={26} className="room-rug" />
        <rect x={30} y={24} width={W - 60} height={H - 48} rx={18} className="room-rug-line" />

        {lit && <circle cx={lit.x} cy={lit.y} r={96} fill="url(#bt-light)" className="seat-light" />}

        {Object.entries(PLACE).map(([agent, p]) => (
          <g key={agent} transform={`translate(${p.x} ${p.y})`} className={`chair ${dim(agent)}`}>
            <Chair side={p.side} head={agent === "founder"} />
          </g>
        ))}

        <TableTop company={company} />
        <CompanyFile x={PLACE.founder.stack[0]} y={PLACE.founder.stack[1]} />
        {SEATS.map(({ agent }) => {
          const desk = desks.get(agent);
          if (!desk?.filed) return null;
          const [x, y] = PLACE[agent].stack;
          return <g key={agent} className={dim(agent)}><PaperStack desk={desk} x={x} y={y} /></g>;
        })}
      </svg>

      <div className="seat is-head" style={pct(PLACE.founder.x, PLACE.founder.y)}>
        <Seal agent="founder" size={46} />
      </div>
      <div className="nameplate is-chair" style={pct(...PLACE.founder.plate)} aria-hidden="true">
        <span className="block max-w-[8rem] truncate">{founder}</span><span className="nameplate-role">Chair</span>
      </div>

      {SEATS.map(({ agent, name, role }) => {
        const p = PLACE[agent];
        const on = speaking === agent;
        const state = `${on ? "is-speaking" : ""} ${speaking && !on ? "is-dim" : ""}`;
        return (
          <div key={agent} className="contents">
            <button type="button" onClick={() => onPick(agent)} aria-label={deskWords(name, desks.get(agent))}
              className={`seat ${state}`} style={pct(p.x, p.y)}>
              <span className="seat-seal"><Seal agent={agent} size={42} /></span>
            </button>
            {/* The name block on the table edge also takes a click; the seat button is the one keyboards reach. */}
            <div className={`nameplate ${state}`} style={pct(...p.plate)} aria-hidden="true" onClick={() => onPick(agent)}>
              <span className="block">{name}</span><span className="nameplate-role">{role}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Under 900 px the table becomes one row of seats that scrolls sideways. */
export function SeatRow({ founder, desks, speaking, onPick }: Omit<Props, "company">) {
  return (
    <div className="seat-row" role="group" aria-label="Department heads at the table">
      <div className="seat-tile is-head">
        <Seal agent="founder" size={38} />
        <span className="nameplate is-chair"><span className="block max-w-[9rem] truncate">{founder}</span><span className="nameplate-role">Chair</span></span>
      </div>
      {SEATS.map(({ agent, name }) => {
        const desk = desks.get(agent);
        const on = speaking === agent;
        return (
          <button key={agent} type="button" onClick={() => onPick(agent)} aria-label={deskWords(name, desk)}
            className={`seat-tile ${on ? "is-speaking" : ""} ${speaking && !on ? "is-dim" : ""}`}>
            <span className="relative">
              <Seal agent={agent} size={38} />
              {desk?.waiting ? <span className="seat-dot" aria-hidden="true" /> : null}
            </span>
            <span className="nameplate"><span className="block whitespace-nowrap">{name}</span>
              <span className="nameplate-role">{desk?.filed ? `${desk.filed} filed` : "Nothing yet"}</span></span>
          </button>
        );
      })}
    </div>
  );
}

export function tableCaption(speaking: AgentKey | null, waiting: number) {
  if (speaking) return `${seatName(speaking)} is speaking`;
  return `Meeting open · ${waiting ? `${waiting} ${waiting === 1 ? "document" : "documents"} on the table` : "nothing waiting for your decision"}`;
}
