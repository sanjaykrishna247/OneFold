/**
 * The 3D Boardroom (loaded only on the Boardroom page), seen from the founder's chair at the head of
 * the table. It draws the room and the seven departments around you, and turns the meeting's live state into body language: thinking, speaking,
 * leaning in, papers waiting on the table, the approval stamp, the CEO's phone and pinned notes.
 * It renders on demand: a gentle 30 fps while people idle, 60 fps during a gesture or the stamp,
 * nothing at all when the tab is hidden, the scene is off screen, or motion is reduced.
 */
import { ContactShadows, Html } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { AgentKey, Company, Output } from "../../../api/types";
import { seatName } from "../../../lib/boardroom";
import { skyFor, type OfficeEvents } from "../../../lib/office";
import { Bookshelf, CoffeeStation, Cup, Easel, LawBooks, Laptop, MeetingTable, Notepad, OfficeChair, Papers, Plant, SEAT_Y, CoffeeTable, LoungeChair, Sofa, TABLE_Y, WaterJug } from "./Furniture";
import { DOC_FONT, GEO, Hover, Part, UI_FONT, canvasTexture, capsule, mix, readPalette, roundedBox, type Palette } from "./kit";
import { HIP_HEIGHT, Hand, Person, headPoint, type Look, type Mood, type Pose } from "./Person";
import { Ceiling, Floor, Lights, ON_WALL, ROOM, Rug, WallArt, WallClock, WallSign, Walls, Whiteboard, Window, type BoardFacts, type Screen } from "./Room";

export type Who = AgentKey | "founder";
export interface OfficeProps {
  company: Company; thinking: AgentKey[]; tooling?: AgentKey[]; events: OfficeEvents; waiting: Output[]; approved: number;
  call: boolean; reduced: boolean; focus: Who | null; resetKey: number;
  onPick: (agent: AgentKey) => void; onFounder: () => void; onDocs: () => void; onReady?: () => void;
}

type V3 = [number, number, number];
interface Figure { who: Who; position: V3; facing: number; scale?: number; arms?: "table" | "lap" | "stand"; look: (p: Palette) => Look; seed: number; speaks?: boolean }

const SIDE_Z = 0.98;
const TABLE = { length: 3.8, depth: 1.4 };
/** The founder's place at the head of the table: the view is from just behind this chair. */
const HEAD_X = -TABLE.length / 2 - 0.55;
/** You stand just behind your chair at the head of the table. */
const EYE = new THREE.Vector3(HEAD_X - 1.0, 1.72, 0);
/** Guest seating along the side walls, facing the table, as in a real boardroom: the customers on a
 * sofa against the window wall on your left, the investors in three armchairs against the right wall. */
const SOFA: V3 = [3.1, 0, ROOM.z0 + 0.6];
const SOFA_TURN = 0;
const LOUNGE: V3 = [2.8, 0, ROOM.z1 - 0.58];
const LOUNGE_TURN = Math.PI;
/** Each armchair, as `[across]` from the middle of the row (seen from the chairs, left to right). */
const ARMCHAIRS = [-0.92, 0, 0.92];

/** A point `[across, back]` from a group's centre, turned with the group. */
function around(base: V3, turn: number, across: number, back: number, y = base[1]): V3 {
  return [base[0] + across * Math.cos(turn) + back * Math.sin(turn), y, base[2] - across * Math.sin(turn) + back * Math.cos(turn)];
}

/** Everyone in the room. In a group, the figure marked `speaks` talks for the panel. You are the founder,
 * so the founder is not drawn; the others look at you when they turn to the chair. */
const FIGURES: Figure[] = [
  { who: "founder", position: [HEAD_X, SEAT_Y, 0], facing: Math.PI / 2, seed: 1,
    look: (p) => ({ skin: p["skin-2"], hair: "side_part", hairColor: p["hair-black"], outfit: "vest", top: p.stamp, sleeve: mix(p.sheet, p.wash, 0.35), bottom: mix(p.wash, p.ink, 0.12), shoes: p["walnut-dark"], build: 1.04 }) },
  // On your right: the CEO, then Marketing.
  { who: "ceo", position: [-1.1, SEAT_Y, SIDE_Z], facing: Math.PI, seed: 2,
    look: (p) => ({ skin: p["skin-4"], hair: "short", hairColor: p["hair-black"], outfit: "shirt", top: p.folder, bottom: mix(p.wash, p.ink, 0.35), shoes: p.ink, build: 1.08 }) },
  { who: "marketing", position: [0.9, SEAT_Y, SIDE_Z], facing: Math.PI, seed: 5,
    look: (p) => ({ skin: p["skin-3"], hair: "curly", hairColor: p["hair-black"], outfit: "tshirt", top: p.marketing, bottom: mix(p.customers, p.ink, 0.35), shoes: p.sheet, scarf: mix(p.brass, p.sticky, 0.25) }) },
  // On your left: the Planner, then Compliance.
  { who: "strategy", position: [-1.1, SEAT_Y, -SIDE_Z], facing: 0, seed: 3,
    look: (p) => ({ skin: p["skin-1"], hair: "long_tied", hairColor: p["hair-brown"], outfit: "sweater", top: mix(p.stamp, p.wash, 0.12), accent: p.sheet, bottom: p.ink, shoes: p.ink, glasses: true, holding: "notepad", build: 0.94 }) },
  { who: "compliance", position: [0.9, SEAT_Y, -SIDE_Z], facing: 0, seed: 4,
    look: (p) => ({ skin: p["skin-5"], hair: "bun", hairColor: p["hair-black"], outfit: "kurta", top: p.seal, bottom: mix(p.wash, p.sheet, 0.3), shoes: p["walnut-dark"], build: 0.94 }) },
  // Across the table from you, by the easel: Pitch.
  { who: "pitch", position: [TABLE.length / 2 + 0.38, SEAT_Y, 0], facing: -Math.PI / 2, seed: 6,
    look: (p) => ({ skin: p["skin-6"], hair: "side_part", hairColor: p["hair-brown"], outfit: "shirt", top: mix(p["sky-day"], p.sheet, 0.25), bottom: p.walnut, shoes: p["walnut-dark"], holding: "clicker", accent: p.stamp }) },
  // The customer panel, on the sofa under the window.
  { who: "customer_panel", position: around(SOFA, SOFA_TURN, -0.62, 0.03, 0.46), facing: SOFA_TURN, arms: "lap", seed: 7,
    look: (p) => ({ skin: p["skin-3"], hair: "short", hairColor: p["hair-black"], outfit: "kurta", top: mix(p.brass, p.sticky, 0.2), bottom: mix(p.wash, p.sheet, 0.4), shoes: p["walnut-dark"] }) },
  { who: "customer_panel", position: around(SOFA, SOFA_TURN, 0, 0.03, 0.46), facing: SOFA_TURN, arms: "lap", seed: 8, speaks: true,
    look: (p) => ({ skin: p["skin-1"], hair: "long_open", hairColor: p["hair-black"], outfit: "tshirt", top: p.customers, bottom: mix(p.customers, p.ink, 0.45), shoes: p.sheet, build: 0.92 }) },
  { who: "customer_panel", position: around(SOFA, SOFA_TURN, 0.62, 0.03, 0.46), facing: SOFA_TURN, arms: "lap", seed: 9,
    look: (p) => ({ skin: p["skin-5"], hair: "curly", hairColor: p["hair-brown"], outfit: "sweater", top: mix(p.wash, p.rule, 0.4), accent: p.sheet, bottom: mix(p.customers, p.ink, 0.35), shoes: p.ink }) },
  // The investor panel, in armchairs against the right wall.
  { who: "investor_panel", position: around(LOUNGE, LOUNGE_TURN, ARMCHAIRS[0], 0.02, SEAT_Y), facing: LOUNGE_TURN, arms: "lap", seed: 10,
    look: (p) => ({ skin: p["skin-2"], hair: "receding", hairColor: p["hair-grey"], outfit: "shirt", top: p.investors, bottom: p.folder, shoes: p.ink, build: 1.06 }) },
  { who: "investor_panel", position: around(LOUNGE, LOUNGE_TURN, ARMCHAIRS[1], 0.02, SEAT_Y), facing: LOUNGE_TURN, arms: "lap", seed: 11, speaks: true,
    look: (p) => ({ skin: p["skin-4"], hair: "bun", hairColor: p["hair-black"], outfit: "sweater", top: mix(p.investors, p.sheet, 0.35), accent: p.sheet, bottom: p.ink, shoes: p.ink, build: 0.94 }) },
  { who: "investor_panel", position: around(LOUNGE, LOUNGE_TURN, ARMCHAIRS[2], 0.02, SEAT_Y), facing: LOUNGE_TURN, arms: "lap", seed: 12,
    look: (p) => ({ skin: p["skin-6"], hair: "short", hairColor: p["hair-brown"], outfit: "shirt", top: mix(p.sheet, p.wash, 0.2), bottom: p.walnut, shoes: p["walnut-dark"] }) },
];

/** During the Launch and Grow stages, Pitch gets up and presents beside the screen. */
const PRESENTING = new Set(["launch", "grow"]);
const PITCH_STANDS: Figure = { ...FIGURES.find((f) => f.who === "pitch")!, position: [ROOM.x1 - 1.9, HIP_HEIGHT, -1.95], facing: -1.3, arms: "stand" };
const figuresFor = (presenting: boolean) => (presenting ? FIGURES.map((f) => (f.who === "pitch" ? PITCH_STANDS : f)) : FIGURES);
/** How long the room keeps smiling after you approve a document. */
const SMILE_MS = 4500;

/** The point each department is looked at: its own head, or its spokesperson's. The others meet your eyes. */
function anchorsOf(figures: Figure[]) {
  const a: Partial<Record<Who, THREE.Vector3>> = {};
  for (const f of figures) if (!a[f.who] || f.speaks) a[f.who] = headPoint(f.position, f.scale);
  a.founder = EYE.clone();
  return a;
}

/** Agent colours for the name tags, as their tokens. */
const DOT: Record<string, keyof Palette> = {
  founder: "stamp", ceo: "ink", strategy: "stamp", compliance: "seal", marketing: "marketing", pitch: "pitch", customer_panel: "customers", investor_panel: "investors",
};

const nameOf = (who: Who, company: Company) => (who === "founder" ? company.founder_name || "You" : seatName(who));

export default function OfficeScene(props: OfficeProps) {
  const pal = useMemo(readPalette, []);
  return (
    <Canvas flat shadows="soft" dpr={[1, 1.5]} frameloop="demand" gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ position: EYE.toArray(), fov: 40, near: 0.05, far: 40 }} onCreated={() => props.onReady?.()}>
      <color attach="background" args={[pal.paper]} />
      <Room pal={pal} {...props} />
    </Canvas>
  );
}

function Room({ pal, company, thinking, tooling = [], events, waiting, approved, call, reduced, focus, resetKey, onPick, onFounder, onDocs }: OfficeProps & { pal: Palette }) {
  const invalidate = useThree((s) => s.invalidate);
  const [hover, setHover] = useState<Who | "papers" | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { document.body.style.cursor = hover ? "pointer" : ""; return () => { document.body.style.cursor = ""; }; }, [hover]);

  const sky = skyFor(now.getHours());
  const activeStage = company.stages.find((s) => s.status === "active")?.key ?? "";
  const presenting = PRESENTING.has(activeStage);
  const figures = useMemo(() => figuresFor(presenting), [presenting]);
  const ANCHOR = useMemo(() => anchorsOf(figures), [figures]);
  const speaker = events.speech && ANCHOR[events.speech.agent] ? events.speech.agent : null;

  // Everyone smiles for a few seconds after you approve a document.
  const [smiling, setSmiling] = useState(false);
  const approvals = events.approvals.length;
  useEffect(() => {
    if (!approvals) return;
    setSmiling(true);
    const t = setTimeout(() => setSmiling(false), SMILE_MS);
    return () => clearTimeout(t);
  }, [approvals]);
  const mood: Mood = events.speech?.flag ? "concern" : smiling ? "smile" : "neutral";

  const thinkingSet = new Set(thinking);
  const busyWithTools = new Set(tooling);
  const nodAt = events.approvals.length ? events.approvals[events.approvals.length - 1].at : null;
  const lit = hover ?? focus;
  const busy = Boolean(speaker || events.approvals.length || events.sticky || events.lean);


  const facts: BoardFacts = useMemo(() => {
    const stages = company.stages;
    const i = Math.max(0, stages.findIndex((s) => s.status === "active"));
    const stage = stages[i] ?? stages[stages.length - 1];
    return {
      stage: stage ? `${stage.label} stage` : "Getting started", step: `Stage ${i + 1} of ${stages.length}`, goal: stage?.goal ?? "",
      health: Math.round(company.health.overall),
      segments: company.health.segments.map((s) => ({ label: s.label, share: s.required ? Math.min(1, s.approved / s.required) : 0 })),
      index: i + 1, total: stages.length,
    };
  }, [company.stages, company.health]);

  // What the screen shows: Pitch's slides while presenting; otherwise the stage dashboard, taking turns
  // with the newest document waiting for you. A line about a waiting document puts that document up at once.
  const [turn, setTurn] = useState(0);
  useEffect(() => { const t = setInterval(() => setTurn((n) => n + 1), presenting ? 7000 : 12000); return () => clearInterval(t); }, [presenting]);
  const screen: Screen = useMemo(() => {
    if (presenting) {
      const slides = slidesFor(company, waiting);
      const n = turn % slides.length;
      return { kind: "slide", n: n + 1, total: slides.length, ...slides[n] };
    }
    const about = events.speech?.output != null ? waiting.find((o) => o.id === events.speech!.output) : undefined;
    const doc = about ?? (turn % 2 ? waiting[0] : undefined);
    if (doc) return { kind: "doc", title: doc.title, agent: seatName(doc.agent), why: doc.content.why, waiting: doc.approval === "pending" };
    return { kind: "board", facts };
  }, [presenting, turn, company, waiting, events.speech, facts]); // eslint-disable-line react-hooks/exhaustive-deps

  // A state change must reach the screen even when nothing is animating (reduced motion).
  useEffect(() => { invalidate(); }, [invalidate, speaker, thinking, tooling, events, waiting.length, call, lit, now, mood, screen]);

  function poseFor(f: Figure): Pose {
    const me = f.who;
    const group = figures.filter((g) => g.who === me).length > 1;
    const voice = !group || Boolean(f.speaks);
    let lookAt: THREE.Vector3 | null = null;
    const to = events.speech?.to;
    if (speaker && speaker !== me) lookAt = ANCHOR[speaker]!;
    else if (speaker === me && !voice) lookAt = ANCHOR[me]!;        // the rest of a panel watch their spokesperson
    else if (speaker === me && to && ANCHOR[to]) lookAt = ANCHOR[to]!;  // the speaker turns to whoever they are talking to
    else if (busyWithTools.has(me as AgentKey)) lookAt = null;              // reading sources: eyes on the laptop
    else if (events.lean?.agent === me) lookAt = ANCHOR.founder!;
    else if (me === "founder" && events.lean?.agent && ANCHOR[events.lean.agent]) lookAt = ANCHOR[events.lean.agent]!;
    return {
      thinking: thinkingSet.has(me as AgentKey) && speaker !== me && voice,
      speaking: speaker === me && Boolean(voice),
      lookAt,
      lean: me === "founder" && Boolean(events.lean),
      nodAt: me === "founder" ? nodAt : null,
      phone: me === "ceo" && call,
      typing: LAPTOP.has(me) && f.arms !== "stand",
      mood,
      listening: Boolean(speaker && speaker !== me),
      // Turning the shoulders, not just the head, to face you or the colleague being spoken to.
      facingSomeone: Boolean((speaker === me && voice && to) || (speaker && to === me) || events.lean?.agent === me),
    };
  }

  const pick = (who: Who) => (who === "founder" ? onFounder() : onPick(who));
  const bubbleAt = (who: Who) => ANCHOR[who]!.clone().add(new THREE.Vector3(0, who === "customer_panel" ? 0.42 : 0.44, 0));

  return (
    <>
      <Rig resetKey={resetKey} lean={Boolean(events.lean)} glance={speaker ? ANCHOR[speaker] ?? null : events.lean?.agent ? ANCHOR[events.lean.agent] ?? null : null} nodAt={nodAt} reduced={reduced} pal={pal} notes={waiting.slice(0, 3).map((o) => o.title)} />
      <Ticker idle={!reduced} busy={busy && !reduced} />
      <Lights pal={pal} sky={sky} />
      <Floor pal={pal} />
      <Walls pal={pal} />
      <Ceiling pal={pal} />
      <Window pal={pal} sky={sky} />
      <WallArt pal={pal} x={LOUNGE[0]} y={1.95} />
      <WallSign pal={pal} name={company.name} />
      <Whiteboard pal={pal} screen={screen} sticky={events.sticky} />
      <WallClock pal={pal} now={now} />
      <Rug pal={pal} />
      <Plant position={[ROOM.x1 - 0.5, 0, ROOM.z0 + 0.5]} pal={pal} />
      <Plant position={[ROOM.x1 - 0.45, 0, ROOM.z1 - 0.45]} pal={pal} />
      <Plant position={[ROOM.x1 - 0.45, 0, -2.3]} pal={pal} />
      <group position={ON_WALL.right.at(5.3, 0)} rotation-y={ON_WALL.right.turn}><Bookshelf position={[0, 0, 0.2]} pal={pal} /></group>
      <group position={ON_WALL.far.at(3.35, 0)} rotation-y={ON_WALL.far.turn}><CoffeeStation position={[0, 0, 0.3]} pal={pal} /></group>

      <MeetingTable pal={pal} length={TABLE.length} depth={TABLE.depth} />
      <TableTop pal={pal} />
      <Sofa position={around(SOFA, SOFA_TURN, 0, 0)} facing={SOFA_TURN} pal={pal} />
      {ARMCHAIRS.map((a) => <LoungeChair key={a} position={around(LOUNGE, LOUNGE_TURN, a, 0)} facing={LOUNGE_TURN} pal={pal} color={mix(pal.investors, pal.ink, 0.18)} />)}
      <CoffeeTable position={around(LOUNGE, LOUNGE_TURN, 0, 0.95)} facing={LOUNGE_TURN} pal={pal} length={1.6} />
      <CoffeeTable position={around(SOFA, SOFA_TURN, 0.55, 0.92)} facing={SOFA_TURN} pal={pal} />
      <Easel position={[4.35, 0, -2.85]} facing={-1.2} pal={pal} />

      {figures.map((f, i) => f.who === "founder" ? null : (
        <group key={i}>
          {f.arms === "table" || !f.arms ? <OfficeChair position={[f.position[0], 0, f.position[2]]} facing={f.facing} pal={pal} /> : null}
          {f.arms === "stand" && <OfficeChair position={[TABLE.length / 2 + 0.38, 0, 0]} facing={-Math.PI / 2} pal={pal} />}
          <Person look={f.look(pal)} pose={poseFor(f)} position={f.position} facing={f.facing} scale={f.scale} arms={f.arms} seed={f.seed}
            reduced={reduced} hovered={lit === f.who} hoverColor={pal.stamp} pal={pal}
            onPick={() => { if (!dragged()) pick(f.who); }} onHover={(on) => setHover(on ? f.who : null)} />
        </group>
      ))}

      {/* Soft contact shadows where furniture and people meet the floor; drawn once, again when Pitch gets up. */}
      <ContactShadows key={presenting ? "up" : "down"} frames={1} position={[(ROOM.x0 + ROOM.x1) / 2, 0.022, 0]} scale={[ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0]}
        far={1.1} blur={2.4} opacity={0.5} resolution={1024} color={pal.ink} />

      <PaperStack pal={pal} count={waiting.length} hovered={hover === "papers"} onHover={(on) => setHover(on ? "papers" : null)} onOpen={() => { if (!dragged()) onDocs(); }} />
      <Tray pal={pal} count={approved} />
      {!reduced && events.approvals.map((a) => <StampFlash key={`${a.id}-${a.at}`} pal={pal} at={a.at} />)}

      {speaker && events.speech && (
        <Html position={bubbleAt(speaker)} center zIndexRange={[30, 10]} className="office-html">
          <div className={`office-bubble ${reduced ? "" : "is-new"}`} key={events.speech.id}>
            <span className="office-who"><i style={{ background: pal[DOT[speaker] ?? "ink"] }} />{nameOf(speaker, company)}</span>
            {events.speech.words}
          </div>
        </Html>
      )}
      {[...thinkingSet].filter((a) => a !== speaker && ANCHOR[a]).map((a) => (
        <Html key={a} position={bubbleAt(a)} center zIndexRange={[30, 10]} className="office-html">
          <div className="office-bubble is-thinking" aria-hidden="true"><span className="writing"><i /><i /><i /></span></div>
        </Html>
      ))}
      {lit && lit !== "papers" && lit !== "founder" && lit !== speaker && !thinkingSet.has(lit as AgentKey) && ANCHOR[lit] && (
        <Html position={bubbleAt(lit)} center zIndexRange={[30, 10]} className="office-html">
          <div className="office-tag"><i style={{ background: pal[DOT[lit] ?? "ink"] }} />{nameOf(lit, company)}</div>
        </Html>
      )}
      {!speaker && (["customer_panel", "investor_panel"] as const).filter((g) => g !== speaker && g !== lit && !thinkingSet.has(g)).map((g) => (
        <Html key={g} position={bubbleAt(g)} center zIndexRange={[30, 10]} className="office-html">
          <button type="button" className="office-chip" tabIndex={-1} aria-hidden="true" onClick={() => onPick(g)}
            onPointerEnter={() => setHover(g)} onPointerLeave={() => setHover(null)}>
            <i style={{ background: pal[DOT[g]] }} />{nameOf(g, company)}
          </button>
        </Html>
      ))}
      {waiting.length > 0 && (hover === "papers" || !events.approvals.length) && (
        <Html position={hover === "papers" ? [PAPERS[0], TABLE_Y + 0.2, PAPERS[2]] : [PAPERS[0] - 0.05, TABLE_Y + 0.05, PAPERS[2] + 0.24]} center zIndexRange={[30, 10]} className="office-html">
          {hover === "papers"
            ? <div className="office-tag">{waiting.length === 1 ? "1 document waits" : `${waiting.length} documents wait`}. Read and decide</div>
            : <div className="office-count" aria-hidden="true">{waiting.length}</div>}
        </Html>
      )}
    </>
  );
}

/** Pitch's slides: the company in one line, where it stands, then the headings of Pitch's own documents. */
function slidesFor(company: Company, waiting: Output[]): { title: string; body: string[] }[] {
  const slides = [
    { title: company.name, body: [company.idea, `${company.city}, ${company.state}`] },
    { title: "Where we are", body: [`Company health ${Math.round(company.health.overall)} out of 100`, ...company.health.segments.map((s) => `${s.label}: ${s.approved} of ${s.required} approved`)] },
  ];
  for (const o of waiting.filter((w) => w.agent === "pitch")) {
    const lines = o.content.blocks.flatMap((b) => (b.type === "text" ? [b.text] : b.type === "list" ? b.items : b.type === "heading" ? [] : []));
    slides.push({ title: o.title, body: [o.content.why, ...lines].filter(Boolean).slice(0, 4) });
  }
  return slides;
}

/** Your place at the head of the table: the papers waiting for you, and the tray for the approved ones. */
const PAPERS: V3 = [-TABLE.length / 2 + 0.36, TABLE_Y, 0.12];
const TRAY: V3 = [-TABLE.length / 2 + 0.36, TABLE_Y, -0.38];

/** Who has a laptop open in front of them, and types on it. */
const LAPTOP = new Set<Who>(["ceo", "marketing", "pitch"]);

/** What sits on the table: laptops (each turned to its owner), the notepad, law books, cups and the water jug. */
function TableTop({ pal }: { pal: Palette }) {
  // A laptop's keys sit about 0.4 m in front of its owner's waist, where the hands reach.
  const y = TABLE_Y, z = SIDE_Z - 0.44;
  return (
    <group>
      <Laptop position={[-1.1, y, z]} facing={0} pal={pal} />
      <Cup position={[-0.68, y, z - 0.02]} pal={pal} />
      <Laptop position={[0.9, y, z]} facing={0} pal={pal} chart />
      <Cup position={[1.32, y, z - 0.04]} pal={pal} color={pal.stamp} />
      <Notepad position={[-1.17, y, -SIDE_Z + 0.37]} pal={pal} turn={0.12} pen={false} />
      <Cup position={[-0.72, y, -z - 0.04]} pal={pal} color={pal.sticky} />
      <LawBooks position={[1.3, y, -z - 0.06]} pal={pal} turn={-0.2} />
      <Papers position={[0.85, y, -z - 0.04]} pal={pal} turn={0.15} />
      <Laptop position={[TABLE.length / 2 - 0.12, y, 0]} facing={Math.PI / 2} pal={pal} />
      <WaterJug position={[0.0, y, 0.05]} pal={pal} />
      <Cup position={[0.22, y, -0.12]} pal={pal} />
      <Cup position={[0.2, y, 0.22]} pal={pal} />
      <Cup position={[PAPERS[0] - 0.2, y, PAPERS[2] + 0.36]} pal={pal} color={pal.stamp} />
    </group>
  );
}

/** Documents waiting for the founder: a sheet, or a small stack, with a rust tab. Click to open. */
function PaperStack({ pal, count, hovered, onHover, onOpen }: { pal: Palette; count: number; hovered: boolean; onHover: (on: boolean) => void; onOpen: () => void }) {
  if (!count) return null;
  const n = Math.min(count, 6);
  return (
    <group position={PAPERS} rotation-y={Math.PI / 2 + 0.08} scale={1.25}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover(true); }} onPointerOut={() => onHover(false)}>
      <Hover.Provider value={{ on: hovered, color: pal.stamp }}>
        {Array.from({ length: n }, (_, i) => (
          <Part key={i} geometry={GEO.box} color={pal.sheet} position={[0, 0.004 + i * 0.008, 0]} rotation={[0, (i % 2 ? 1 : -1) * 0.05 * i, 0]} scale={[0.24, 0.006, 0.32]} />
        ))}
        {[0, 1, 2, 3].map((r) => <Part key={r} geometry={GEO.box} color={pal.rule} position={[-0.02, 0.009 + (n - 1) * 0.008, -0.08 + r * 0.05]} scale={[0.15, 0.001, 0.008]} outline={false} shadow={false} />)}
        <Part geometry={GEO.box} color={pal.stamp} position={[0.1, 0.008 + (n - 1) * 0.008, -0.175]} scale={[0.08, 0.006, 0.08]} />
        {count > 1 && <Part geometry={GEO.disc} color={pal.stamp} position={[0.13, 0.012 + n * 0.008, 0.16]} scale={[0.035, 0.008, 0.035]} />}
      </Hover.Provider>
    </group>
  );
}

/** Approved papers rest in a tray by the founder's elbow. */
function Tray({ pal, count }: { pal: Palette; count: number }) {
  const n = Math.min(count, 6);
  return (
    <group position={TRAY} rotation-y={Math.PI / 2}>
      <Part geometry={GEO.box} color={pal["walnut-dark"]} position={[0, 0.006, 0]} scale={[0.3, 0.012, 0.38]} outline={false} />
      {[[-0.15, 0], [0.15, 0]].map(([x], i) => <Part key={i} geometry={GEO.box} color={pal["walnut-dark"]} position={[x, 0.03, 0]} scale={[0.012, 0.05, 0.38]} outline={false} />)}
      <Part geometry={GEO.box} color={pal["walnut-dark"]} position={[0, 0.03, -0.19]} scale={[0.3, 0.05, 0.012]} outline={false} />
      {Array.from({ length: n }, (_, i) => <Part key={i} geometry={GEO.box} color={pal.sheet} position={[0, 0.016 + i * 0.005, 0]} scale={[0.24, 0.004, 0.32]} outline={false} />)}
    </group>
  );
}

/** The approval: the stamp comes down on a sheet, leaves its rust mark, and the sheet slides into the tray. */
function StampFlash({ pal, at }: { pal: Palette; at: number }) {
  const stamp = useRef<THREE.Group>(null!);
  const sheet = useRef<THREE.Group>(null!);
  const mark = useRef<THREE.Mesh>(null!);
  const from = new THREE.Vector3(PAPERS[0], TABLE_Y + 0.06, PAPERS[2]), to = new THREE.Vector3(TRAY[0], TABLE_Y + 0.05, TRAY[2]);
  useFrame(() => {
    const t = (Date.now() - at) / 1000;
    const down = t < 0.35 ? t / 0.35 : t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.25);
    stamp.current.position.set(from.x, from.y + 0.004 + (1 - down) * 0.5, from.z);
    stamp.current.visible = t < 0.85;
    mark.current.visible = t > 0.38;
    const slide = Math.min(1, Math.max(0, (t - 0.9) / 0.6));
    const e = 1 - Math.pow(1 - slide, 3);
    sheet.current.position.lerpVectors(from, to, e);
    sheet.current.visible = t < 1.6;
  });
  return (
    <group>
      <group ref={sheet} rotation-y={Math.PI / 2}>
        <Part geometry={GEO.box} color={pal.sheet} scale={[0.3, 0.006, 0.4]} />
        <mesh ref={mark} position={[0, 0.004, 0.04]} rotation={[-Math.PI / 2, 0, -0.14]}>
          <planeGeometry args={[0.24, 0.15]} />
          <meshBasicMaterial color={pal.stamp} transparent opacity={0.85} />
        </mesh>
      </group>
      <group ref={stamp}>
        <Part geometry={GEO.box} color={pal.stamp} position={[0, 0.03, 0]} scale={[0.26, 0.06, 0.17]} />
        <Part geometry={GEO.box} color={pal.walnut} position={[0, 0.075, 0]} scale={[0.2, 0.03, 0.12]} />
        <Part geometry={GEO.cyl} color={pal.walnut} position={[0, 0.16, 0]} scale={[0.04, 0.16, 0.04]} />
        <Part geometry={GEO.sphere} color={pal.walnut} position={[0, 0.27, 0]} scale={0.07} />
      </group>
    </group>
  );
}

/** Set while the pointer is dragging the view, so letting go over a person does not also pick them. */
let dragDistance = 0;
const dragged = () => dragDistance > 6;

/** How far you can turn your head from the chair, and how far you can zoom in (as a share of the field of view). */
const TURN = { yaw: 0.5, pitch: 0.22, zoom: 2.2 };
/** Your head looks down the table, a little downward, so your own papers sit at the bottom of the view. */
const REST_PITCH = -0.2;
/** The most your head turns by itself toward a speaker, in radians. */
const GLANCE = 0.32;

/** The camera is your eyes: seated at the head of the table, looking down it. Drag to turn your head,
 * pinch or Ctrl/⌘ with the wheel to zoom; you lean in when you message, and nod when you approve. */
function Rig({ resetKey, lean, glance, nodAt, reduced, pal, notes }: { resetKey: number; lean: boolean; glance: THREE.Vector3 | null; nodAt: number | null; reduced: boolean; pal: Palette; notes: string[] }) {
  const you = useRef<THREE.Group>(null!);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const aim = useRef({ yaw: 0, pitch: 0, zoom: 1 });
  const now = useRef({ yaw: 0, pitch: 0, zoom: 1, lean: 0, glance: 0 });

  // The field of view follows the frame's shape, so the whole far wall fits at any width.
  const baseFov = useMemo(() => {
    const aspect = size.width / Math.max(1, size.height);
    const v = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(39)) / aspect);
    return THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(v), 34, 58);
  }, [size.width, size.height]);

  useLayoutEffect(() => {
    aim.current = { yaw: 0, pitch: 0, zoom: 1 };
    if (reduced) now.current = { yaw: 0, pitch: 0, zoom: 1, lean: 0, glance: 0 };
    camera.rotation.order = "YXZ";
    invalidate();
  }, [camera, resetKey, reduced, invalidate]);

  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; dragDistance = 0; };
    const onMove = (e: PointerEvent) => {
      if (!down || !e.buttons) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      dragDistance += Math.hypot(dx, dy);
      down = { x: e.clientX, y: e.clientY };
      const k = 0.0032 / aim.current.zoom;
      aim.current.yaw = THREE.MathUtils.clamp(aim.current.yaw + dx * k, -TURN.yaw, TURN.yaw);
      aim.current.pitch = THREE.MathUtils.clamp(aim.current.pitch + dy * k, -TURN.pitch, TURN.pitch);
      el.style.cursor = "grabbing";
      invalidate();
    };
    const onUp = () => { down = null; el.style.cursor = ""; };
    // The wheel scrolls the page; pinch (which arrives as Ctrl and the wheel) or Ctrl/⌘ with the wheel zooms.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      aim.current.zoom = THREE.MathUtils.clamp(aim.current.zoom * Math.exp(-e.deltaY * 0.004), 1, TURN.zoom);
      invalidate();
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      el.removeEventListener("wheel", onWheel);
    };
  }, [gl, invalidate]);

  useFrame((_, dt) => {
    const c = now.current, a = aim.current;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 10);
    c.yaw += (a.yaw - c.yaw) * k;
    c.pitch += (a.pitch - c.pitch) * k;
    c.zoom += (a.zoom - c.zoom) * k;
    c.lean += ((lean && !reduced ? 1 : 0) - c.lean) * (1 - Math.exp(-dt * 4));
    // You turn your head a little toward whoever has the floor, as anyone at a meeting does; your own drag adds to it.
    const toward = glance && !reduced ? THREE.MathUtils.clamp(Math.atan2(glance.z - EYE.z, glance.x - EYE.x), -GLANCE, GLANCE) : 0;
    c.glance += (toward - c.glance) * (1 - Math.exp(-dt * 2.5));
    // A nod: the view dips and comes back up once, just after you approve.
    const t = nodAt ? (Date.now() - nodAt) / 1000 : 9;
    const nod = !reduced && t < 0.9 ? Math.sin((t / 0.9) * Math.PI * 2) * 0.07 * (1 - t / 0.9) : 0;
    camera.position.set(EYE.x + c.lean * 0.2, EYE.y - c.lean * 0.04, EYE.z);
    camera.rotation.set(REST_PITCH - c.pitch - nod + c.lean * 0.02, -Math.PI / 2 - c.yaw - c.glance, 0, "YXZ");
    const fov = baseFov / c.zoom;
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    const settling = Math.abs(a.yaw - c.yaw) + Math.abs(a.pitch - c.pitch) + Math.abs(a.zoom - c.zoom) > 1e-4;
    if (settling) invalidate();
    // Your own hands and notebook stay at the bottom of your view as you turn.
    you.current.position.copy(camera.position);
    you.current.quaternion.copy(camera.quaternion);
  });
  return <group ref={you}><YourHands pal={pal} notes={notes} /></group>;
}

/** You, at the bottom of the view: your left hand holding an open notebook listing what waits for your
 * decision, your right hand with a pen.
 * Placed in camera space: x right, y up, the view looks down -z. */
function YourHands({ pal, notes }: { pal: Palette; notes: string[] }) {
  const skin = pal["skin-2"], sleeve = mix(pal.sheet, pal.wash, 0.35), cover = pal.folder;
  const page = useMemo(() => canvasTexture(400, 280, (ctx) => {
    ctx.fillStyle = pal.sheet; ctx.fillRect(0, 0, 400, 280);
    ctx.strokeStyle = mix(pal.rule, pal.sheet, 0.2); ctx.lineWidth = 2;
    for (let y = 46; y < 280; y += 30) { ctx.beginPath(); ctx.moveTo(14, y); ctx.lineTo(386, y); ctx.stroke(); }
    ctx.strokeStyle = mix(pal.rule, pal.ink, 0.3); ctx.beginPath(); ctx.moveTo(200, 0); ctx.lineTo(200, 280); ctx.stroke();
    ctx.fillStyle = pal.ink; ctx.font = `600 22px ${UI_FONT}`; ctx.fillText("To decide today", 24, 34);
    ctx.font = `400 20px ${DOC_FONT}`;
    const lines = notes.length ? notes.map((t, i) => `${i + 1}. ${t}`) : ["Nothing waits for your decision."];
    lines.forEach((t, i) => { let line = t; while (ctx.measureText(line).width > 350 && line.length > 4) line = `${line.slice(0, -2)}…`; ctx.fillText(line, 24, 72 + i * 30); });
  }), [pal, notes.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group>
      <group position={[-0.34, -0.25, -0.6]} rotation={[0.95, 0.2, 0.14]} scale={0.78}>
        <Part geometry={roundedBox(0.3, 0.012, 0.21, 0.008)} color={cover} shadow={false} outline={false} />
        <mesh position={[0, 0.0065, 0]} rotation-x={-Math.PI / 2}><planeGeometry args={[0.285, 0.198]} /><meshStandardMaterial map={page} roughness={0.9} /></mesh>
        {/* The left hand holds the notebook's outer edge, thumb over the page. */}
        <group position={[-0.16, -0.01, 0.03]} rotation={[0, 0, -1.45]}>
          <group rotation={[Math.PI / 2, 0, 0]}><Hand side={1} skin={skin} /></group>
          <Part geometry={capsule(0.042, 0.22)} color={sleeve} position={[0.16, 0, 0.0]} rotation={[0, 0, Math.PI / 2]} shadow={false} outline={false} />
        </group>
      </group>
      <group position={[0.31, -0.24, -0.56]} rotation={[0.35, 0.2, 2.55]} scale={0.85}>
        <Hand side={-1} skin={skin} />
        <group position={[0.004, -0.06, 0.02]} rotation={[0.55, 0, 0]}>
          <Part geometry={GEO.cyl} color={pal.stamp} position={[0, 0.02, 0]} scale={[0.0055, 0.13, 0.0055]} shadow={false} outline={false} />
        </group>
        <Part geometry={capsule(0.042, 0.22)} color={sleeve} position={[0, 0.15, 0.02]} shadow={false} outline={false} />
      </group>
    </group>
  );
}

/** Asks for frames only while something moves, and never when the tab or the scene is out of sight. */
function Ticker({ idle, busy }: { idle: boolean; busy: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const live = useRef({ busy, seen: true });
  live.current.busy = busy;
  // Shadows are soft and people move a little, so the shadow map is redrawn every other frame.
  useEffect(() => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; }, [gl]);
  useFrame(() => {
    frames.current += 1;
    if (!idle || frames.current % 2 === 0) gl.shadowMap.needsUpdate = true;
    // During a gesture or the stamp, ask for the next frame from inside this one: the loop keeps running at full rate.
    if (live.current.busy && live.current.seen && !document.hidden) invalidate();
  });
  useEffect(() => {
    let raf = 0, last = 0;
    const io = new IntersectionObserver(([e]) => { live.current.seen = e.isIntersecting; if (e.isIntersecting) invalidate(); });
    io.observe(gl.domElement);
    const fps = busy ? 60 : idle ? 30 : 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!fps || document.hidden || !live.current.seen) return;
      if (t - last >= 1000 / fps - 4) { last = t; invalidate(); }
    };
    if (fps) raf = requestAnimationFrame(loop);
    // A small counter for checking the frame rate during development.
    if (import.meta.env.DEV) {
      const w = window as unknown as { __officeFrames?: () => number; __officeStats?: () => object };
      w.__officeFrames = () => frames.current;
      w.__officeStats = () => ({ target: fps, calls: gl.info.render.calls, triangles: gl.info.render.triangles });
    }
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [idle, busy, invalidate, gl]);
  return null;
}
