/** The room itself: floor, four walls, ceiling and its lights, the window, whiteboard, clock, sign, art and the rug. */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Sky } from "../../../lib/office";
import { GEO, Part, canvasTexture, mix, roundedBox, DOC_FONT, UI_FONT, type Palette } from "./kit";

export const ROOM = { x0: -6.4, x1: 6.4, z0: -4.2, z1: 4.2, h: 3.2 };
const WALL = 0.16;

/** What the screen shows: the stage dashboard, a document waiting for you, or one of Pitch's slides. */
export type Screen =
  | { kind: "board"; facts: BoardFacts }
  | { kind: "doc"; title: string; agent: string; why: string; waiting: boolean }
  | { kind: "slide"; n: number; total: number; title: string; body: string[] };

export interface BoardFacts { stage: string; step: string; goal: string; health: number; segments: { label: string; share: number }[]; index: number; total: number }

type V3 = [number, number, number];
/** Where things hang on each wall: the far wall faces you, the window wall is on your left, the shelf wall on your right.
 * `at(u, y)` takes the world position along the wall (z on the far wall, x on the side walls). Inside a wall's
 * group, +z comes out of the wall into the room and +x runs left to right as you face the wall. */
export const ON_WALL = {
  far: { at: (x: number, y: number): V3 => [ROOM.x1 - WALL, y, x], turn: -Math.PI / 2 },
  left: { at: (x: number, y: number): V3 => [x, y, ROOM.z0 + WALL], turn: 0 },
  right: { at: (x: number, y: number): V3 => [x, y, ROOM.z1 - WALL], turn: Math.PI },
};

export function Floor({ pal }: { pal: Palette }) {
  const w = ROOM.x1 - ROOM.x0, d = ROOM.z1 - ROOM.z0;
  const planks = useMemo(() => {
    const t = canvasTexture(1024, 720, (ctx) => {
      ctx.fillStyle = mix(mix(pal.wash, pal.sheet, 0.35), pal.brass, 0.07); ctx.fillRect(0, 0, 1024, 720);
      ctx.strokeStyle = mix(pal.wash, pal.walnut, 0.2); ctx.lineWidth = 2;
      for (let y = 0; y < 720; y += 48) {
        ctx.fillStyle = mix(pal.wash, pal.sheet, 0.2 + ((y / 48) % 4) * 0.06); ctx.globalAlpha = 0.35; ctx.fillRect(0, y, 1024, 48); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke();
        const off = (y / 48) % 3 * 170;
        for (let x = off; x < 1024; x += 512) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 48); ctx.stroke(); }
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(w / 10.4, d / 7.2);
    t.anisotropy = 8;
    return t;
  }, [pal, w, d]);
  return (
    <mesh position={[(ROOM.x0 + ROOM.x1) / 2, 0, (ROOM.z0 + ROOM.z1) / 2]} rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[w, d]} />
      <meshStandardMaterial map={planks} roughness={0.6} />
    </mesh>
  );
}

/** Four walls with a walnut skirting, and a warm slatted wood panel behind the whiteboard on the far wall. */
export function Walls({ pal }: { pal: Palette }) {
  const wall = mix(pal.sheet, pal.paper, 0.35);
  const skirting = pal["walnut-dark"];
  const w = ROOM.x1 - ROOM.x0, d = ROOM.z1 - ROOM.z0, cx = (ROOM.x0 + ROOM.x1) / 2, cz = (ROOM.z0 + ROOM.z1) / 2, h = ROOM.h;
  const sides: { pos: V3; scale: V3; color: string }[] = [
    { pos: [cx, h / 2, ROOM.z0 + WALL / 2], scale: [w, h, WALL], color: wall },
    { pos: [cx, h / 2, ROOM.z1 - WALL / 2], scale: [w, h, WALL], color: wall },
    { pos: [ROOM.x1 - WALL / 2, h / 2, cz], scale: [WALL, h, d], color: mix(wall, pal.wash, 0.25) },
    { pos: [ROOM.x0 + WALL / 2, h / 2, cz], scale: [WALL, h, d], color: wall },
  ];
  return (
    <group>
      {sides.map((s, i) => <Part key={i} geometry={GEO.box} color={s.color} position={s.pos} scale={s.scale} outline={false} shadow={false} />)}
      <Part geometry={GEO.box} color={skirting} position={[cx, 0.06, ROOM.z0 + WALL + 0.01]} scale={[w, 0.12, 0.02]} outline={false} />
      <Part geometry={GEO.box} color={skirting} position={[cx, 0.06, ROOM.z1 - WALL - 0.01]} scale={[w, 0.12, 0.02]} outline={false} />
      <Part geometry={GEO.box} color={skirting} position={[ROOM.x1 - WALL - 0.01, 0.06, cz]} scale={[0.02, 0.12, d]} outline={false} />
      <SlatPanel pal={pal} />
    </group>
  );
}

/** Vertical walnut slats on the far wall: the room's warm feature wall. */
function SlatPanel({ pal }: { pal: Palette }) {
  const width = 5.6, n = 40, gap = width / n;
  const { at, turn } = ON_WALL.far;
  return (
    <group position={at(BOARD_X, ROOM.h / 2)} rotation-y={turn}>
      <Part geometry={GEO.box} color={pal["walnut-dark"]} position={[0, 0, 0.005]} scale={[width + 0.04, ROOM.h, 0.01]} outline={false} shadow={false} />
      {Array.from({ length: n }, (_, i) => (
        <Part key={i} geometry={GEO.box} color={mix(pal.walnut, pal.brass, (i % 3) * 0.06)} position={[-width / 2 + gap * (i + 0.5), 0, 0.03]} scale={[gap * 0.62, ROOM.h, 0.04]} outline={false} shadow={false} />
      ))}
    </group>
  );
}

const PENDANT_Y = 2.6;

/** The ceiling: flush light panels in a grid and a slim linear pendant over the meeting table. */
export function Ceiling({ pal }: { pal: Palette }) {
  const w = ROOM.x1 - ROOM.x0, d = ROOM.z1 - ROOM.z0;
  const glow = mix(pal.sheet, pal.sticky, 0.25);
  const panels: [number, number][] = [];
  for (const x of [-3.6, -1.2, 1.2, 3.6]) for (const z of [-2.6, 2.6]) panels.push([x, z]);
  return (
    <group>
      <mesh position={[(ROOM.x0 + ROOM.x1) / 2, ROOM.h, (ROOM.z0 + ROOM.z1) / 2]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={mix(pal.sheet, pal.paper, 0.2)} roughness={0.95} />
      </mesh>
      {panels.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, ROOM.h - 0.012, z]}>
          <Part geometry={GEO.box} color={mix(pal.rule, pal.sheet, 0.4)} scale={[1.24, 0.02, 0.64]} outline={false} shadow={false} />
          <Part geometry={GEO.box} color={glow} kind="glow" position={[0, -0.012, 0]} scale={[1.16, 0.01, 0.56]} outline={false} shadow={false} />
        </group>
      ))}
      {/* The linear pendant over the table, on two thin cables. */}
      <group position={[0.2, PENDANT_Y, 0]}>
        {[-1.3, 1.3].map((x) => <Part key={x} geometry={GEO.cyl} color={pal.rule} position={[x, (ROOM.h - PENDANT_Y) / 2, 0]} scale={[0.005, ROOM.h - PENDANT_Y, 0.005]} outline={false} shadow={false} />)}
        <Part geometry={roundedBox(3.1, 0.05, 0.12, 0.02)} color={mix(pal.brass, pal.sheet, 0.25)} kind="metal" outline={false} shadow={false} />
        <Part geometry={GEO.box} color={glow} kind="glow" position={[0, -0.037, 0]} scale={[2.96, 0.008, 0.1]} outline={false} shadow={false} />
      </group>
    </group>
  );
}

export function Rug({ pal }: { pal: Palette }) {
  return (
    <group position={[0.1, 0.006, 0]}>
      <Part geometry={roundedBox(6.0, 0.012, 3.7, 0.12)} color={mix(pal.wash, pal.stamp, 0.3)} shadow={false} outline={false} />
      <Part geometry={roundedBox(5.7, 0.014, 3.4, 0.1)} color={mix(pal.sheet, pal.stamp, 0.1)} shadow={false} outline={false} />
    </group>
  );
}

const SKY_LIGHT: Record<Sky, { sun: string; power: number }> = {
  morning: { sun: "sky-morning", power: 1.6 },
  day: { sun: "sheet", power: 1.8 },
  evening: { sun: "sky-evening", power: 1.3 },
  night: { sun: "sky-night", power: 0.4 },
};

/** A bright, even office light: sky and floor bounce, the ceiling panels, and daylight through the
 * window wall casting soft shadows across the floor. */
export function Lights({ pal, sky }: { pal: Palette; sky: Sky }) {
  const light = SKY_LIGHT[sky];
  const sun = useRef<THREE.DirectionalLight>(null!);
  const scene = useThree((s) => s.scene);
  useEffect(() => { scene.add(sun.current.target); sun.current.target.position.set(0.5, 0, 0.5); }, [scene]);
  const warm = mix(pal.sheet, pal.sticky, 0.35);
  return (
    <>
      <hemisphereLight args={[pal.sheet, mix(pal.wash, pal.walnut, 0.2), 1.25]} />
      <ambientLight intensity={0.45} color={warm} />
      <directionalLight ref={sun} position={[2, 9, -10]} intensity={light.power} color={pal[light.sun as keyof Palette]} castShadow
        shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005} shadow-normalBias={0.025} shadow-radius={5}
        shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={7} shadow-camera-bottom={-7} shadow-camera-near={1} shadow-camera-far={30} />
      <directionalLight position={[-6, 7, 4]} intensity={0.55} color={warm} />
      <pointLight position={[0, 2.6, 0]} intensity={sky === "night" ? 10 : 6} distance={10} decay={1.6} color={warm} />
      <pointLight position={[3.6, 2.9, 0]} intensity={sky === "night" ? 7 : 4} distance={9} decay={1.6} color={warm} />
    </>
  );
}

/** The long window on the left wall; its sky is morning, day, evening or night by the founder's clock. */
export function Window({ pal, sky, x = 1.4, w = 7.6, h = 2.5, yc = 1.6 }: { pal: Palette; sky: Sky; x?: number; w?: number; h?: number; yc?: number }) {
  const W = Math.round((320 * w) / h), H = 320;
  const tex = useMemo(() => canvasTexture(W, H, (ctx) => {
    const top = pal[`sky-${sky}` as keyof Palette];
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mix(top, pal.ink, sky === "night" ? 0.25 : 0.02));
    g.addColorStop(1, mix(top, pal.sheet, sky === "night" ? 0.08 : 0.55));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (sky === "night") {
      ctx.fillStyle = pal.sheet;
      ctx.beginPath(); ctx.arc(W * 0.76, 70, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = mix(top, pal.ink, 0.25); ctx.beginPath(); ctx.arc(W * 0.76 - 10, 63, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = mix(pal.sheet, pal.brass, 0.3);
      for (let i = 0; i < 14; i++) ctx.fillRect((i * 173) % W, 20 + ((i * 61) % 130), 3, 3);
    } else {
      ctx.fillStyle = mix(pal.sheet, sky === "evening" ? pal.stamp : pal.brass, sky === "day" ? 0.08 : 0.35);
      ctx.beginPath(); ctx.arc(sky === "morning" ? W * 0.2 : sky === "evening" ? W * 0.8 : W * 0.6, sky === "day" ? 60 : 150, 30, 0, Math.PI * 2); ctx.fill();
      // A few soft clouds.
      ctx.fillStyle = mix(pal.sheet, top, 0.15); ctx.globalAlpha = 0.8;
      [[0.15, 70], [0.42, 45], [0.7, 95], [0.9, 55]].forEach(([fx, y]) => { const cx = fx * W; [[0, 0, 34], [30, 6, 26], [-28, 8, 24]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(cx + dx, y + dy, r, 0, Math.PI * 2); ctx.fill(); }); });
      ctx.globalAlpha = 1;
    }
    // Trees, then the city behind them.
    const city = mix(top, pal.ink, sky === "night" ? 0.55 : 0.25);
    ctx.fillStyle = city;
    for (let x = 0, i = 0; x < W; x += 46, i++) { const bh = 60 + ((i * 37) % 90); ctx.fillRect(x, H - bh, 42, bh); }
    if (sky === "night") {
      ctx.fillStyle = mix(pal.brass, pal.sheet, 0.4);
      for (let x = 0, i = 0; x < W; x += 46, i++) { const bh = 60 + ((i * 37) % 90); for (let y = H - bh + 14; y < H - 10; y += 22) if ((x + y + i) % 3) ctx.fillRect(x + 10 + ((y + i) % 2) * 14, y, 6, 8); }
    }
    ctx.fillStyle = mix(pal.seal, top, sky === "night" ? 0.6 : 0.2);
    for (let x = 10, i = 0; x < W; x += 70, i++) { ctx.beginPath(); ctx.arc(x, H - 10, 30 + (i % 3) * 8, 0, Math.PI * 2); ctx.fill(); }
  }), [pal, sky, W]);
  const frame = mix(pal.sheet, pal.wash, 0.3);
  const panes = Math.max(2, Math.round(w / 1.15));
  const { at, turn } = ON_WALL.left;
  return (
    <group position={at(x, yc)} rotation-y={turn}>
      <mesh position={[0, 0, 0.012]}><planeGeometry args={[w, h]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      {[h / 2, -h / 2].map((py) => <Part key={py} geometry={GEO.box} color={frame} position={[0, py, 0.04]} scale={[w + 0.12, 0.08, 0.06]} outline={false} />)}
      {Array.from({ length: panes + 1 }, (_, i) => -w / 2 + (w / panes) * i).map((px) => <Part key={px} geometry={GEO.box} color={frame} position={[px, 0, 0.04]} scale={[0.07, h, 0.06]} outline={false} />)}
      <Part geometry={GEO.box} color={frame} position={[0, -h / 2 - 0.06, 0.1]} scale={[w + 0.3, 0.05, 0.18]} outline={false} />
      {/* Light linen curtains, drawn to the sides. */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (w / 2 + 0.28), -0.12, 0.14]}>
          {[0, 1, 2].map((i) => <Part key={i} geometry={GEO.cyl} color={mix(pal.sheet, pal.wash, 0.45 + (i % 2) * 0.15)} position={[(i - 1) * 0.1, 0, 0]} scale={[0.07, h + 0.3, 0.07]} outline={false} />)}
        </group>
      ))}
    </group>
  );
}

/** Two framed prints: quiet shapes in the palette, for the shelf wall. */
export function WallArt({ pal, x, y }: { pal: Palette; x: number; y: number }) {
  const prints = useMemo(() => [0, 1].map((k) => canvasTexture(240, 300, (ctx) => {
    ctx.fillStyle = pal.sheet; ctx.fillRect(0, 0, 240, 300);
    if (k === 0) {
      ctx.fillStyle = mix(pal.stamp, pal.wash, 0.2); ctx.beginPath(); ctx.arc(120, 130, 70, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.folder; ctx.fillRect(40, 200, 160, 18);
    } else {
      ctx.fillStyle = mix(pal.seal, pal.wash, 0.2); ctx.beginPath(); ctx.moveTo(30, 240); ctx.lineTo(120, 70); ctx.lineTo(210, 240); ctx.fill();
      ctx.fillStyle = mix(pal.brass, pal.sheet, 0.2); ctx.beginPath(); ctx.arc(170, 80, 24, 0, Math.PI * 2); ctx.fill();
    }
  })), [pal]);
  const { at, turn } = ON_WALL.right;
  return (
    <group position={at(x, y)} rotation-y={turn}>
      {prints.map((t, i) => (
        <group key={i} position={[(i - 0.5) * 0.78, i ? -0.06 : 0.04, 0.02]}>
          <Part geometry={GEO.box} color={pal.ink} scale={[0.62, 0.76, 0.03]} outline={false} />
          <mesh position={[0, 0, 0.017]}><planeGeometry args={[0.54, 0.68]} /><meshStandardMaterial map={t} roughness={0.8} /></mesh>
        </group>
      ))}
    </group>
  );
}

/** Across the far wall, the screen sits left of the middle so the Pitch lead never hides it. */
export const BOARD_X = 0;
const TV = { w: 3.2, h: 1.8, y: 1.85 };

/** A large wall-mounted screen showing the live stage and company health, redrawn when they change,
 * with a low walnut media console under it. */
export function Whiteboard({ pal, screen, sticky }: { pal: Palette; screen: Screen; sticky: { id: number; text: string } | null }) {
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => { document.fonts?.ready.then(() => setFontsReady(true)); }, []);
  const key = JSON.stringify(screen);
  const tex = useMemo(() => canvasTexture(1600, 900, (ctx) => drawScreen(ctx, pal, screen)), [key, pal, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const { w, h } = TV;
  return (
    <group position={ON_WALL.far.at(BOARD_X, 0)} rotation-y={ON_WALL.far.turn}>
      <group position={[0, TV.y, 0.1]}>
        <Part geometry={roundedBox(w + 0.06, 0.05, h + 0.06, 0.012)} color={mix(pal.ink, pal.folder, 0.3)} kind="metal" rotation={[Math.PI / 2, 0, 0]} outline={false} />
        <mesh position={[0, 0, 0.027]}><planeGeometry args={[w, h]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
        {/* A faint sheen across the glass. */}
        <mesh position={[0, 0, 0.029]}><planeGeometry args={[w, h]} /><meshStandardMaterial color={pal.sheet} transparent opacity={0.05} roughness={0.1} metalness={0.4} /></mesh>
        <Part geometry={GEO.sphere} color={pal.seal} kind="glow" position={[w / 2 - 0.05, -h / 2 - 0.018, 0.03]} scale={0.006} outline={false} shadow={false} />
        {sticky && <Sticky key={sticky.id} pal={pal} text={sticky.text} position={[w / 2 + 0.1, h / 2 - 0.36, 0.05]} />}
      </group>
      <Console pal={pal} />
    </group>
  );
}

/** The low media console under the screen: walnut doors, a charcoal top, a speaker bar and a small plant. */
function Console({ pal }: { pal: Palette }) {
  const w = 2.5, d = 0.42, h = 0.5;
  return (
    <group position={[0, 0, d / 2 + 0.02]}>
      <Part geometry={roundedBox(w, h - 0.08, d, 0.02)} color={pal.walnut} position={[0, 0.08 + (h - 0.08) / 2, 0]} />
      <Part geometry={GEO.box} color={pal.folder} position={[0, h + 0.012, 0]} scale={[w + 0.04, 0.024, d + 0.02]} />
      {[-0.94, -0.31, 0.31, 0.94].map((x) => (
        <group key={x}>
          <Part geometry={GEO.box} color={mix(pal.walnut, pal.brass, 0.12)} position={[x, 0.08 + (h - 0.08) / 2, d / 2 + 0.002]} scale={[0.6, h - 0.14, 0.01]} outline={false} />
          <Part geometry={GEO.box} color={pal.brass} kind="metal" position={[x + 0.24, 0.3, d / 2 + 0.012]} scale={[0.012, 0.12, 0.012]} outline={false} shadow={false} />
        </group>
      ))}
      {[-1.15, 1.15].map((x) => <Part key={x} geometry={GEO.box} color={pal.ink} kind="metal" position={[x, 0.04, 0]} scale={[0.03, 0.08, d - 0.06]} outline={false} />)}
      <Part geometry={roundedBox(1.3, 0.07, 0.1, 0.03)} color={pal.ink} position={[0, h + 0.06, -0.06]} />
      <group position={[-0.95, h + 0.024, 0]}>
        <Part geometry={GEO.cyl} color={pal.sheet} position={[0, 0.09, 0]} scale={[0.07, 0.18, 0.07]} />
        {[0, 1, 2, 3, 4].map((i) => <Part key={i} geometry={GEO.ico} color={i % 2 ? pal.seal : mix(pal.seal, pal.sticky, 0.3)} position={[Math.sin(i * 1.3) * 0.06, 0.24 + (i % 3) * 0.05, Math.cos(i * 1.3) * 0.05]} scale={0.06} />)}
      </group>
      <group position={[0.9, h + 0.024, 0.02]}>
        {[0, 1, 2].map((i) => <Part key={i} geometry={GEO.box} color={[pal.stamp, pal.folder, pal.sheet][i]} position={[0, 0.015 + i * 0.03, 0]} rotation={[0, i * 0.15, 0]} scale={[0.26, 0.028, 0.2]} />)}
      </group>
    </group>
  );
}

function drawScreen(ctx: CanvasRenderingContext2D, pal: Palette, sc: Screen) {
  const W = 1600, H = 900;
  if (sc.kind === "slide") return drawSlide(ctx, pal, sc);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, mix(pal.folder, pal.ink, 0.35)); g.addColorStop(1, mix(pal.folder, pal.investors, 0.18));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (sc.kind === "doc") return drawDoc(ctx, pal, sc);
  drawBoard(ctx, pal, sc.facts);
}

/** A document waiting for you: who wrote it, its title, and why it matters. */
function drawDoc(ctx: CanvasRenderingContext2D, pal: Palette, d: Extract<Screen, { kind: "doc" }>) {
  const soft = mix(pal.sheet, pal.folder, 0.4);
  ctx.fillStyle = soft; ctx.font = `600 40px ${UI_FONT}`; ctx.fillText(`On the table, from ${d.agent}`, 90, 130);
  ctx.fillStyle = pal.sheet; ctx.font = `700 92px ${UI_FONT}`; wrap(ctx, d.title, 84, 250, 1420, 100, 2);
  ctx.fillStyle = soft; ctx.font = `400 46px ${DOC_FONT}`; wrap(ctx, d.why, 90, 470, 1400, 64, 4);
  if (d.waiting) {
    ctx.fillStyle = pal.stamp; ctx.beginPath(); ctx.roundRect(90, 760, 560, 72, 36); ctx.fill();
    ctx.fillStyle = pal.sheet; ctx.font = `600 36px ${UI_FONT}`; ctx.fillText("Waiting for your decision", 128, 808);
  }
}

/** One of Pitch's slides: a light slide with a rust rule, the title, a few points, and the slide count. */
function drawSlide(ctx: CanvasRenderingContext2D, pal: Palette, sl: Extract<Screen, { kind: "slide" }>) {
  ctx.fillStyle = pal.sheet; ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = pal.stamp; ctx.fillRect(90, 110, 120, 12);
  ctx.fillStyle = pal.ink; ctx.font = `700 96px ${UI_FONT}`; wrap(ctx, sl.title, 86, 240, 1420, 104, 2);
  ctx.font = `400 46px ${DOC_FONT}`; ctx.fillStyle = mix(pal.ink, pal.sheet, 0.2);
  let y = 420;
  for (const line of sl.body.slice(0, 4)) {
    ctx.fillStyle = pal.stamp; ctx.beginPath(); ctx.arc(104, y - 14, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = mix(pal.ink, pal.sheet, 0.2);
    const before = y; y = wrapRows(ctx, line, 136, y, 1360, 58, 2) + 82;
    if (y - before > 300) break;
  }
  ctx.fillStyle = mix(pal.ink, pal.sheet, 0.45); ctx.font = `500 32px ${UI_FONT}`; ctx.fillText(`Pitch, slide ${sl.n} of ${sl.total}`, 90, 850);
}

/** Like `wrap`, and returns the y of the last line drawn. */
function wrapRows(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, line: number, max: number) {
  const words = text.split(" ");
  let row = "", n = 0;
  for (const w of words) {
    const next = row ? `${row} ${w}` : w;
    if (ctx.measureText(next).width > width && row) {
      if (n === max - 1) { ctx.fillText(`${row}…`, x, y + n * line); return y + n * line; }
      ctx.fillText(row, x, y + n * line); n += 1; row = w;
    } else row = next;
  }
  if (row) ctx.fillText(row, x, y + n * line);
  return y + n * line;
}

/** The dashboard: the stage, its goal, progress through the six stages, and the health ring. */
function drawBoard(ctx: CanvasRenderingContext2D, pal: Palette, f: BoardFacts) {
  const soft = mix(pal.sheet, pal.folder, 0.4), dim = mix(pal.sheet, pal.folder, 0.62);
  // Left: the stage.
  ctx.fillStyle = soft; ctx.font = `600 40px ${UI_FONT}`; ctx.fillText(f.step, 90, 130);
  ctx.fillStyle = pal.sheet; ctx.font = `700 120px ${UI_FONT}`; ctx.fillText(f.stage, 84, 268);
  ctx.fillStyle = soft; ctx.font = `400 44px ${DOC_FONT}`; wrap(ctx, f.goal, 90, 360, 820, 60, 4);
  // Progress through the stages, as six segments.
  const seg = 820 / Math.max(1, f.total);
  for (let i = 0; i < f.total; i++) {
    ctx.fillStyle = i < f.index - 1 ? pal.seal : i === f.index - 1 ? pal.stamp : mix(pal.folder, pal.sheet, 0.14);
    ctx.beginPath(); ctx.roundRect(90 + i * seg, 720, seg - 14, 18, 9); ctx.fill();
  }
  ctx.fillStyle = dim; ctx.font = `500 32px ${UI_FONT}`; ctx.fillText("Your company file", 90, 800);
  // Right: health, as a ring with the score, and the four areas.
  const cx = 1250, cy = 290, r = 150;
  const tone = f.health >= 60 ? pal.seal : f.health >= 30 ? pal.brass : pal.stamp;
  ctx.lineCap = "round"; ctx.lineWidth = 26;
  ctx.strokeStyle = mix(pal.folder, pal.sheet, 0.14); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = mix(tone, pal.sheet, 0.15); ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, f.health / 100)); ctx.stroke();
  ctx.fillStyle = pal.sheet; ctx.textAlign = "center"; ctx.font = `700 120px ${UI_FONT}`; ctx.fillText(String(f.health), cx, cy + 40);
  ctx.fillStyle = soft; ctx.font = `600 34px ${UI_FONT}`; ctx.fillText("Company health", cx, cy + r + 76);
  ctx.textAlign = "left";
  f.segments.forEach((sg, i) => {
    const x = 1020 + (i % 2) * 240, y = 600 + Math.floor(i / 2) * 120;
    ctx.fillStyle = soft; ctx.font = `500 30px ${UI_FONT}`; ctx.fillText(sg.label, x, y);
    ctx.fillStyle = mix(pal.folder, pal.sheet, 0.14); ctx.beginPath(); ctx.roundRect(x, y + 18, 200, 14, 7); ctx.fill();
    ctx.fillStyle = mix(pal.seal, pal.sheet, 0.2); ctx.beginPath(); ctx.roundRect(x, y + 18, Math.max(14, 200 * sg.share), 14, 7); ctx.fill();
  });
  ctx.strokeStyle = mix(pal.folder, pal.sheet, 0.12); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(960, 90); ctx.lineTo(960, 810); ctx.stroke();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, line: number, max: number) {
  const words = text.split(" ");
  let row = "", n = 0;
  for (const w of words) {
    const next = row ? `${row} ${w}` : w;
    if (ctx.measureText(next).width > width && row) {
      if (n === max - 1) { ctx.fillText(`${row}…`, x, y + n * line); return; }
      ctx.fillText(row, x, y + n * line); n += 1; row = w;
    } else row = next;
  }
  if (row) ctx.fillText(row, x, y + n * line);
}

/** A founder note, pinned to the whiteboard's edge for a few seconds after it is saved. */
function Sticky({ pal, text, position }: { pal: Palette; text: string; position: [number, number, number] }) {
  const tex = useMemo(() => canvasTexture(320, 320, (ctx) => {
    ctx.fillStyle = pal.sticky; ctx.fillRect(0, 0, 320, 320);
    ctx.fillStyle = pal.stamp; ctx.font = `700 30px ${UI_FONT}`; ctx.fillText("New note", 24, 50);
    ctx.fillStyle = pal.ink; ctx.font = `600 38px ${DOC_FONT}`; wrap(ctx, text, 24, 104, 276, 46, 5);
  }), [pal, text]);
  const g = useRef<THREE.Group>(null!);
  const born = useRef(performance.now());
  useFrame(() => {
    const t = Math.min(1, (performance.now() - born.current) / 260);
    const s = t < 1 ? 0.6 + 0.4 * (1 - Math.pow(1 - t, 3)) : 1;
    g.current.scale.setScalar(s);
  });
  return (
    <group ref={g} position={position} rotation-z={0.06}>
      <mesh castShadow><planeGeometry args={[0.8, 0.8]} /><meshStandardMaterial map={tex} roughness={0.9} /></mesh>
      <Part geometry={GEO.sphere} color={pal.stamp} position={[0, 0.36, 0.02]} scale={0.04} outline={false} />
    </group>
  );
}

/** The wall clock shows the founder's real local time. */
export function WallClock({ pal, now }: { pal: Palette; now: Date }) {
  const face = useMemo(() => canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = pal.sheet; ctx.beginPath(); ctx.arc(128, 128, 126, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.ink;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.save(); ctx.translate(128 + Math.sin(a) * 104, 128 - Math.cos(a) * 104); ctx.rotate(a);
      ctx.fillRect(-3, -(i % 3 ? 7 : 12), 6, i % 3 ? 14 : 24); ctx.restore();
    }
  }), [pal]);
  const minutes = now.getMinutes() + now.getSeconds() / 60;
  const hours = (now.getHours() % 12) + minutes / 60;
  return (
    <group position={ON_WALL.far.at(3.45, 2.2)} rotation-y={ON_WALL.far.turn}>
      <Part geometry={GEO.disc} color={pal.ink} rotation={[Math.PI / 2, 0, 0]} scale={[0.29, 0.05, 0.29]} outline={false} />
      <mesh position={[0, 0, 0.027]}><circleGeometry args={[0.26, 40]} /><meshStandardMaterial map={face} roughness={0.6} /></mesh>
      <group position={[0, 0, 0.035]} rotation-z={-(hours / 12) * Math.PI * 2}>
        <Part geometry={GEO.box} color={pal.ink} position={[0, 0.06, 0]} scale={[0.022, 0.14, 0.008]} outline={false} />
      </group>
      <group position={[0, 0, 0.04]} rotation-z={-(minutes / 60) * Math.PI * 2}>
        <Part geometry={GEO.box} color={pal.ink} position={[0, 0.09, 0]} scale={[0.014, 0.2, 0.008]} outline={false} />
      </group>
      <Part geometry={GEO.disc} color={pal.stamp} position={[0, 0, 0.045]} rotation={[Math.PI / 2, 0, 0]} scale={[0.018, 0.01, 0.018]} outline={false} />
    </group>
  );
}

/** The company's name in light letters on the slat wall above the screen, with a soft glow behind. */
export function WallSign({ pal, name }: { pal: Palette; name: string }) {
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => { document.fonts?.ready.then(() => setFontsReady(true)); }, []);
  const tex = useMemo(() => canvasTexture(1400, 180, (ctx) => {
    ctx.clearRect(0, 0, 1400, 180);
    let size = 96;
    ctx.font = `600 ${size}px ${UI_FONT}`;
    while (ctx.measureText(name).width > 1300 && size > 40) { size -= 4; ctx.font = `600 ${size}px ${UI_FONT}`; }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = mix(pal.sticky, pal.sheet, 0.3); ctx.shadowBlur = 28;
    ctx.fillStyle = pal.sheet; ctx.fillText(name, 700, 92);
    ctx.shadowBlur = 0; ctx.fillText(name, 700, 92);
  }), [pal, name, fontsReady]);
  return (
    <group position={ON_WALL.far.at(BOARD_X, TV.y + TV.h / 2 + 0.3)} rotation-y={ON_WALL.far.turn}>
      <mesh position={[0, 0, 0.075]}><planeGeometry args={[2.2, 0.283]} /><meshBasicMaterial map={tex} transparent toneMapped={false} /></mesh>
    </group>
  );
}
