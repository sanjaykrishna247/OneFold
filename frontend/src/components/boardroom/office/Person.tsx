/**
 * A seated person, built from simple shapes at adult proportions: the head is about a seventh
 * of standing height, the torso narrows at the waist, arms have an upper arm, forearm and a
 * mitten hand, and the legs bend at the knee. The pose follows the meeting: thinking, speaking,
 * looking at whoever has the floor, leaning in, nodding, on the phone.
 */
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { GEO, Hover, Part, Soft, canvasTexture, capsule, mix, roundedBox, type Palette } from "./kit";

export type HairStyle = "short" | "side_part" | "curly" | "long_tied" | "bun" | "long_open" | "receding";
export type Outfit = "blazer" | "sweater" | "kurta" | "vest" | "shirt" | "tshirt" | "top";
export type Holding = "notepad" | "clicker" | null;

export interface Look {
  skin: string; hair: HairStyle; hairColor: string; outfit: Outfit;
  top: string; sleeve?: string; bottom: string; shoes: string;
  accent?: string; tie?: string; glasses?: boolean; scarf?: string; holding?: Holding; build?: number;
}

export type Mood = "neutral" | "smile" | "concern";

export interface Pose {
  thinking: boolean; speaking: boolean; lookAt: THREE.Vector3 | null;
  /** Talking with someone face to face: the shoulders turn with the head. */
  facingSomeone?: boolean;
  lean: boolean; nodAt: number | null; phone: boolean; typing: boolean;
  /** The face: a smile after an approval, concern at a warning. */
  mood: Mood;
  /** Someone else has the floor: an occasional small nod while listening. */
  listening: boolean;
}

interface Props {
  look: Look; pose: Pose; position: [number, number, number]; facing: number; scale?: number;
  seed: number; reduced: boolean; hovered: boolean; hoverColor: string; arms?: "table" | "lap" | "stand"; pal: Palette;
  onPick?: () => void; onHover?: (on: boolean) => void;
}

/** The torso's outline from hips to shoulders, turned on a lathe and flattened front to back. */
const PROFILE: [number, number][] = [[0.001, -0.09], [0.15, -0.085], [0.168, -0.03], [0.152, 0.05], [0.142, 0.13], [0.158, 0.25], [0.182, 0.35],
   [0.198, 0.41], [0.178, 0.46], [0.11, 0.495], [0.05, 0.505], [0.001, 0.505]];
const TORSO = new THREE.LatheGeometry(PROFILE.map(([x, y]) => new THREE.Vector2(x, y)), 32);
/** The same torso with its texture seam at the back, so a painted front (a blazer's shirt and tie) sits on the chest. */
const TORSO_FRONT = new THREE.LatheGeometry(PROFILE.map(([x, y]) => new THREE.Vector2(x, y)), 32, Math.PI);

/** Where a point on the chest falls in TORSO_FRONT's texture: `dx` metres across, `y` up from the waist. */
function chestUV(dx: number, y: number, size: number): [number, number] {
  let j = 0;
  while (j < PROFILE.length - 2 && PROFILE[j + 1][1] < y) j++;
  const [r0, y0] = PROFILE[j], [r1, y1] = PROFILE[j + 1];
  const f = y1 === y0 ? 0 : Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
  const r = r0 + (r1 - r0) * f, v = (j + f) / (PROFILE.length - 1);
  return [(0.5 + dx / r / (2 * Math.PI)) * size, (1 - v) * size];
}

/** The front of a blazer, painted to follow the chest: the shirt in a V, the tie, the lapels and a button. */
function blazerFront(shirt: string, tie: string | undefined, lapel: string) {
  const S = 1024;
  return canvasTexture(S, S, (ctx) => {
    const at = (dx: number, y: number) => chestUV(dx, y, S);
    const poly = (pts: [number, number][], color: string) => {
      ctx.fillStyle = color; ctx.beginPath();
      pts.forEach(([dx, y], i) => { const [x, yy] = at(dx, y); if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy); });
      ctx.closePath(); ctx.fill();
    };
    ctx.clearRect(0, 0, S, S);
    poly([[-0.05, 0.475], [0.05, 0.475], [0, 0.335]], shirt);
    if (tie) {
      poly([[-0.008, 0.468], [0.008, 0.468], [0.006, 0.45], [-0.006, 0.45]], tie);
      poly([[-0.006, 0.45], [0.006, 0.45], [0.011, 0.36], [0, 0.345], [-0.011, 0.36]], tie);
    }
    for (const sd of [-1, 1]) poly([[sd * 0.05, 0.478], [sd * 0.07, 0.47], [sd * 0.012, 0.318], [0, 0.322], [sd * 0.002, 0.335]], lapel);
    const [bx, by] = at(0, 0.29); ctx.fillStyle = lapel; ctx.beginPath(); ctx.arc(bx, by, 6, 0, Math.PI * 2); ctx.fill();
  });
}
const SKIRT = new THREE.CylinderGeometry(0.168, 0.2, 1, 28, 1, true);

const SHOULDER: [number, number, number] = [0.2, 0.415, 0];
const HEAD_Y = 0.655;        // head centre above the waist
const WAIST_Y = 0.1;         // waist above the seat

const MOUTH_H = 0.0075;
/** The lower half of a ring: a smile. */
const SMILE = (() => { const g = new THREE.TorusGeometry(0.019, 0.0034, 6, 16, Math.PI); g.rotateZ(Math.PI); return g; })();
const UPPER = 0.255, FORE = 0.235;   // shoulder to elbow, elbow to the middle of the hand

/**
 * Two-bone reach: the shoulder and elbow angles that put the hand at `hand` (torso space),
 * with the elbow pushed toward `pole`. Used for the phone at the ear.
 */
export function reach(side: 1 | -1, hand: [number, number, number], pole: [number, number, number]) {
  const S = new THREE.Vector3(side * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
  const H = new THREE.Vector3(...hand);
  const dir = H.clone().sub(S).normalize();
  const d = Math.min(UPPER + FORE - 1e-3, S.distanceTo(H));
  const a = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
  const p = new THREE.Vector3(...pole);
  p.sub(dir.clone().multiplyScalar(p.dot(dir))).normalize();
  const E = S.clone().addScaledVector(dir, a).addScaledVector(p, h);
  const upper = E.clone().sub(S).normalize();
  const fore = S.clone().addScaledVector(dir, d).sub(E).normalize();
  const y = upper.clone().negate();
  const z = fore.clone().sub(upper.clone().multiplyScalar(fore.dot(upper))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z), "XYZ");
  return { x: e.x, y: e.y, z: e.z, e: -Math.acos(Math.max(-1, Math.min(1, upper.dot(fore)))) };
}
const PHONE = reach(-1, [-0.135, 0.63, 0.035], [-0.7, -0.45, 0.55]);
/** Seated at the table: hands on the keyboard of a laptop in front, or resting on the table's edge.
 * Points are in torso space: +z forward, y up from the waist; the table top is 0.21 above the waist. */
const KEYS = { r: reach(-1, [-0.1, 0.225, 0.4], [-0.8, -0.6, -0.1]), l: reach(1, [0.1, 0.225, 0.4], [0.8, -0.6, -0.1]) };
const REST = { r: reach(-1, [-0.15, 0.215, 0.34], [-0.8, -0.7, -0.2]), l: reach(1, [0.15, 0.215, 0.34], [0.8, -0.7, -0.2]) };
/** Writing on a pad: the pen hand moves in small loops across the page; points in torso space. */
const WRITE_POLE: [number, number, number] = [-0.8, -0.6, -0.15];
const writeAt = (t: number) => reach(-1, [-0.07 + 0.025 * Math.sin(t * 2.2) + 0.006 * Math.sin(t * 19), 0.235 + 0.004 * Math.max(0, Math.sin(t * 19)), 0.36 + 0.008 * Math.sin(t * 1.1)], WRITE_POLE);
/** Standing to present: the clicker hand held forward, the other arm loose at the side. */
const STAND = { r: reach(-1, [-0.22, 0.2, 0.3], [-0.8, -0.5, -0.2]), l: reach(1, [0.23, -0.04, 0.06], [0.5, 0, -0.85]) };
/** On a sofa: hands loosely in the lap. */
const LAP = { r: reach(-1, [-0.12, 0.02, 0.24], [-0.6, -0.3, -0.4]), l: reach(1, [0.12, 0.02, 0.24], [0.6, -0.3, -0.4]) };
const damp = (from: number, to: number, k: number) => from + (to - from) * k;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where a seated figure's eyes are in the room, for others to look at. */
export const headPoint = (position: [number, number, number], scale = 1) =>
  new THREE.Vector3(position[0], position[1] + (WAIST_Y + HEAD_Y) * scale, position[2]);

export function Person({ look, pose, position, facing, scale = 1, seed, reduced, hovered, hoverColor, arms = "table", pal, onPick, onHover }: Props) {
  const ink = pal.ink;
  const torso = useRef<THREE.Group>(null!);
  const head = useRef<THREE.Group>(null!);
  const rArm = useRef<THREE.Group>(null!), rFore = useRef<THREE.Group>(null!);
  const lArm = useRef<THREE.Group>(null!), lFore = useRef<THREE.Group>(null!);
  const eyes = useRef<THREE.Group>(null!);
  const mouth = useRef<THREE.Mesh>(null!);
  const smile = useRef<THREE.Mesh>(null!);
  const brows = useRef<(THREE.Group | null)[]>([]);
  const now = useRef({ lean: 0, turn: 0, yaw: 0, pitch: 0, rsx: 0, rsy: 0, rsz: 0, re: 0, lsx: 0, lsy: 0, lsz: 0, le: 0 });

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime + seed * 7.3;
    const k = reduced ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 7);
    const c = now.current;

    // Where to look: at a speaker, at the founder, at the laptop, or an occasional idle glance.
    let yaw = 0;
    if (pose.lookAt) {
      const dx = pose.lookAt.x - position[0], dz = pose.lookAt.z - position[2];
      yaw = Math.max(-1.5, Math.min(1.5, wrap(Math.atan2(dx, dz) - facing)));
    } else if (!reduced) {
      yaw = 0.32 * Math.sin(t * 0.45) * Math.max(0, Math.sin(t * 0.17 + seed) * 1.6 - 0.6);
    }
    let pitch = pose.thinking && !pose.lookAt ? 0.38 : 0.04;
    if (pose.listening && !reduced && Math.sin(t * 0.6 + seed) > 0.35) pitch += 0.07 * Math.max(0, Math.sin(t * 2.4));
    if (pose.nodAt !== null && !reduced) {
      const n = (Date.now() - pose.nodAt) / 1000;
      if (n >= 0 && n < 1) pitch += 0.26 * Math.sin(n * Math.PI * 4) * (1 - n);
    }
    const lean = (pose.lean ? 0.2 : pose.thinking ? 0.1 : pose.speaking ? -0.05 : 0) + (arms === "lap" ? -0.1 : 0);

    const share = pose.facingSomeone && pose.lookAt ? 0.45 : 0.3;
    c.turn = damp(c.turn, yaw * share, k);
    c.yaw = damp(c.yaw, yaw * (1 - share), k);
    c.pitch = damp(c.pitch, pitch, pose.nodAt !== null ? 1 : k);
    c.lean = damp(c.lean, lean, k);
    torso.current.rotation.set(c.lean, c.turn, 0);
    head.current.rotation.set(c.pitch, c.yaw, pose.phone ? 0.16 : pose.speaking && !reduced ? 0.04 * Math.sin(t * 2.3) : 0);
    if (!reduced) torso.current.scale.y = 1 + 0.012 * Math.sin(t * 1.7);

    // Arms: hands on the keyboard or resting on the table, in the lap on the sofa, a speaking gesture, or a phone.
    const home = arms === "lap" ? LAP : arms === "stand" ? STAND : pose.typing ? KEYS : REST;
    const writes = arms === "table" && look.holding === "notepad";
    const tap = !reduced && pose.typing ? 0.06 : 0;
    let rs = { ...home.r, e: home.r.e + tap * Math.max(0, Math.sin(t * 13)) };
    if (pose.phone) rs = PHONE;
    else if (writes && !pose.speaking) rs = reduced ? writeAt(0) : writeAt(t);
    else if (pose.speaking) rs = { x: -1.05 + (reduced ? 0 : 0.16 * Math.sin(t * 2.1)), y: 0, z: -0.5, e: -0.95 - (reduced ? 0 : 0.3 * Math.sin(t * 3.1)) };
    const ls = { ...home.l, e: home.l.e + tap * Math.max(0, Math.sin(t * 13 + 1.7)) };
    c.rsx = damp(c.rsx, rs.x, k); c.rsy = damp(c.rsy, rs.y, k); c.rsz = damp(c.rsz, rs.z, k); c.re = damp(c.re, rs.e, k);
    c.lsx = damp(c.lsx, ls.x, k); c.lsy = damp(c.lsy, ls.y, k); c.lsz = damp(c.lsz, ls.z, k); c.le = damp(c.le, ls.e, k);
    rArm.current.rotation.set(c.rsx, c.rsy, c.rsz); rFore.current.rotation.x = c.re;
    lArm.current.rotation.set(c.lsx, c.lsy, c.lsz); lFore.current.rotation.x = c.le;

    // A blink every few seconds, and a mouth that opens and closes while speaking.
    const period = 3.2 + (seed % 3) * 0.7;
    eyes.current.scale.y = !reduced && (t % period) < 0.13 ? 0.12 : pose.mood === "smile" ? 0.72 : 1;
    // Brows: raised at the inner ends with concern, lifted a little with a smile.
    const browTurn = pose.mood === "concern" ? 0.32 : 0.1, browLift = pose.mood === "concern" ? 0.006 : pose.mood === "smile" ? 0.004 : 0;
    brows.current.forEach((b, i) => { if (!b) return; const s = i ? 1 : -1; b.rotation.z = damp(b.rotation.z, -s * browTurn, k); b.position.y = damp(b.position.y, 0.04 + browLift, k); });
    const smiling = pose.mood === "smile" && !pose.speaking;
    smile.current.visible = smiling;
    mouth.current.visible = !smiling;
    mouth.current.scale.x = pose.mood === "concern" ? 0.026 : 0.036;
    const open = pose.speaking ? (reduced ? 2.2 : 1 + 2.6 * Math.abs(Math.sin(t * 8.5)) * (0.55 + 0.45 * Math.sin(t * 2.2))) : 1;
    mouth.current.scale.y = MOUTH_H * open;
  });

  const skinShade = useMemo(() => mix(look.skin, ink, 0.14), [look.skin, ink]);
  const lips = useMemo(() => mix(mix(look.skin, pal.flag, 0.4), ink, 0.2), [look.skin, pal.flag, ink]);
  const sleeve = look.sleeve ?? look.top;
  const front = useMemo(() => (look.outfit === "blazer" ? blazerFront(look.accent ?? pal.sheet, look.tie, mix(look.top, ink, 0.18)) : null), [look.outfit, look.accent, look.tie, look.top, pal.sheet, ink]);
  const forearm = look.outfit === "tshirt" ? look.skin : sleeve;
  const w = look.build ?? 1;

  return (
    <group position={position} rotation-y={facing} scale={scale}
      onClick={(e) => { e.stopPropagation(); onPick?.(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}>
      <Hover.Provider value={{ on: hovered, color: hoverColor }}>
      <Soft.Provider value={true}>
        {arms === "stand" ? <StandingLegs color={look.bottom} shoes={look.shoes} /> : <Legs color={look.bottom} shoes={look.shoes} />}
        <group ref={torso} position={[0, WAIST_Y, 0]}>
          <group scale={[w, 1, 1]}>
            <Part geometry={TORSO} color={look.top} scale={[1, 1, 0.64]} />
            {front && (
              <mesh geometry={TORSO_FRONT} scale={[1, 1, 0.64]}>
                <meshStandardMaterial map={front} transparent alphaTest={0.4} roughness={0.75} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
              </mesh>
            )}
          </group>
          <Clothes look={look} pal={pal} />
          <Arm side={-1} groupRef={rArm} foreRef={rFore} sleeve={sleeve} forearm={forearm} skin={look.skin} w={w} short={look.outfit === "tshirt"}>
            {pose.phone ? <Phone ink={ink} /> : look.holding === "clicker" ? <Clicker ink={ink} accent={look.accent ?? ink} /> : look.holding === "notepad" && !pose.speaking ? <Pen color={pal.stamp} ink={ink} /> : null}
          </Arm>
          <Arm side={1} groupRef={lArm} foreRef={lFore} sleeve={sleeve} forearm={forearm} skin={look.skin} w={w} short={look.outfit === "tshirt"} />
          <Part geometry={GEO.cyl} color={look.skin} position={[0, 0.535, 0]} scale={[0.046, 0.09, 0.044]} />
          <group ref={head} position={[0, HEAD_Y, 0.004]} rotation-order="YXZ">
            <Part geometry={GEO.smooth} color={look.skin} scale={[0.093, 0.113, 0.102]} />
            {[-1, 1].map((s) => <Part key={s} geometry={GEO.sphere} color={skinShade} position={[s * 0.091, -0.005, -0.004]} scale={[0.012, 0.026, 0.02]} outline={false} />)}
            <Part geometry={GEO.sphere} color={skinShade} position={[0, -0.016, 0.1]} scale={[0.014, 0.02, 0.016]} outline={false} />
            <group ref={eyes} position={[0, 0.014, 0.09]}>
              {[-1, 1].map((s) => (
                <group key={s} position={[s * 0.034, 0, 0]}>
                  <Part geometry={GEO.sphere} color={pal.sheet} scale={[0.017, 0.0125, 0.008]} outline={false} shadow={false} />
                  <Part geometry={GEO.sphere} color={mix(look.hairColor, ink, 0.5)} position={[0, 0, 0.005]} scale={[0.0095, 0.0105, 0.006]} outline={false} shadow={false} />
                  <Part geometry={GEO.sphere} color={pal.sheet} kind="glow" position={[0.003, 0.004, 0.0105]} scale={0.0022} outline={false} shadow={false} />
                </group>
              ))}
            </group>
            {[-1, 1].map((s, i) => (
              <group key={s} ref={(g) => { brows.current[i] = g; }} position={[s * 0.035, 0.04, 0.094]} rotation={[0, 0, s * -0.1]}>
                <Part geometry={GEO.box} color={look.hairColor} scale={[0.034, 0.006, 0.008]} outline={false} shadow={false} />
              </group>
            ))}
            <mesh ref={smile} geometry={SMILE} position={[0, -0.042, 0.096]} visible={false}>
              <meshStandardMaterial color={lips} roughness={0.8} />
            </mesh>
            <mesh ref={mouth} geometry={GEO.box} position={[0, -0.05, 0.094]} scale={[0.036, MOUTH_H, 0.01]}>
              <meshStandardMaterial color={lips} flatShading roughness={0.8} />
            </mesh>
            <Hair style={look.hair} color={look.hairColor} />
            {look.glasses && <Glasses ink={ink} />}
          </group>
        </group>
      </Soft.Provider>
      </Hover.Provider>
    </group>
  );
}

/** Thighs forward along the seat, shins down to the floor, flat shoes. */
function Legs({ color, shoes }: { color: string; shoes: string }) {
  return (
    <>
      <Part geometry={GEO.sphere} color={color} position={[0, 0.07, -0.01]} scale={[0.17, 0.085, 0.15]} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Part geometry={capsule(0.068, 0.32)} color={color} position={[s * 0.092, 0.075, 0.2]} rotation={[Math.PI / 2, 0, 0]} />
          <Part geometry={capsule(0.056, 0.34)} color={color} position={[s * 0.096, -0.15, 0.42]} />
          <Part geometry={GEO.box} color={shoes} position={[s * 0.096, -0.425, 0.47]} scale={[0.09, 0.065, 0.2]} />
        </group>
      ))}
    </>
  );
}

/** Standing: legs straight down from the hips to flat shoes on the floor, 0.92 below the hips. */
export const HIP_HEIGHT = 0.92;
function StandingLegs({ color, shoes }: { color: string; shoes: string }) {
  return (
    <>
      <Part geometry={GEO.sphere} color={color} position={[0, 0.06, -0.01]} scale={[0.17, 0.09, 0.13]} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Part geometry={capsule(0.068, 0.32)} color={color} position={[s * 0.09, -0.17, 0]} />
          <Part geometry={capsule(0.056, 0.34)} color={color} position={[s * 0.094, -0.56, 0.005]} />
          <Part geometry={GEO.box} color={shoes} position={[s * 0.094, -0.885, 0.05]} scale={[0.09, 0.065, 0.22]} />
        </group>
      ))}
    </>
  );
}

/** A short t-shirt sleeve: a slightly flared tube over the top of the upper arm, with a hemmed edge. */
const SHORT_SLEEVE = new THREE.CylinderGeometry(0.06, 0.066, 1, 18);

function Arm({ side, groupRef, foreRef, sleeve, forearm, skin, w, short = false, children }: {
  side: 1 | -1; groupRef: React.RefObject<THREE.Group>; foreRef: React.RefObject<THREE.Group>;
  sleeve: string; forearm: string; skin: string; w: number; short?: boolean; children?: ReactNode;
}) {
  return (
    <group ref={groupRef} position={[side * SHOULDER[0] * w, SHOULDER[1], SHOULDER[2]]}>
      <Part geometry={GEO.sphere} color={sleeve} scale={0.058} />
      {short ? (
        <>
          <Part geometry={capsule(0.046, 0.17)} color={skin} position={[0, -0.125, 0]} />
          <Part geometry={SHORT_SLEEVE} color={sleeve} position={[0, -0.055, 0]} scale={[1, 0.11, 1]} />
          <Part geometry={GEO.ring} color={mix(sleeve, skin, 0.08)} position={[0, -0.11, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.064, 0.064, 0.05]} outline={false} shadow={false} />
        </>
      ) : (
        <Part geometry={capsule(0.05, 0.17)} color={sleeve} position={[0, -0.125, 0]} />
      )}
      <group ref={foreRef} position={[0, -0.255, 0]}>
        <Part geometry={capsule(0.043, 0.15)} color={forearm} position={[0, -0.105, 0]} />
        <group position={[0, -0.215, 0]}>
          <Hand side={side} skin={skin} />
          {children}
        </group>
      </group>
    </group>
  );
}

/** What each outfit adds to the plain torso: a shirt V and tie, a collar, a kurta hem, a scarf. */
function Clothes({ look, pal }: { look: Look; pal: Palette }) {
  const shirt = look.accent ?? pal.sheet;
  const z = 0.122;
  const parts: ReactNode[] = [];
  if (look.outfit === "tshirt") {
    // A crew neck and a hem band at the waist, a shade darker than the shirt.
    const band = mix(look.top, pal.ink, 0.16);
    parts.push(<Part key="neck" geometry={GEO.ring} color={band} position={[0, 0.492, 0.004]} rotation={[Math.PI / 2 - 0.12, 0, 0]} scale={[0.06, 0.054, 0.07]} outline={false} />);
    parts.push(<Part key="hem" geometry={GEO.ring} color={band} position={[0, -0.04, 0.0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.165, 0.106, 0.04]} outline={false} shadow={false} />);
  }
  if (look.outfit === "sweater" || look.outfit === "shirt") {
    parts.push(<Part key="c" geometry={GEO.cyl} color={look.outfit === "sweater" ? shirt : look.top} position={[0, 0.49, 0.008]} scale={[0.062, 0.035, 0.054]} />);
  }
  if (look.outfit === "kurta" || look.outfit === "vest") {
    const kurta = look.outfit === "vest" ? (look.sleeve ?? look.top) : look.top;
    parts.push(<Part key="hem" geometry={SKIRT} color={kurta} position={[0, -0.13, 0.01]} scale={[1, 0.17, 0.74]} />);
    parts.push(<Part key="lap" geometry={GEO.box} color={kurta} position={[0, -0.03, 0.17]} scale={[0.3, 0.018, 0.22]} />);
    parts.push(<Part key="col" geometry={GEO.cyl} color={kurta} position={[0, 0.5, 0.006]} scale={[0.054, 0.04, 0.048]} />);
    parts.push(<Part key="pl" geometry={GEO.box} color={mix(kurta, pal.ink, 0.22)} position={[0, 0.4, z - 0.004]} scale={[0.018, 0.13, 0.006]} rotation={[-0.15, 0, 0]} outline={false} />);
  }
  if (look.scarf) {
    // A soft loop scarf: one loop snug round the neck, a second, looser loop dipping onto the chest.
    parts.push(<Part key="s" geometry={GEO.ring} color={look.scarf} position={[0, 0.49, 0.012]} rotation={[Math.PI / 2 - 0.15, 0, 0]} scale={[0.078, 0.07, 0.26]} />);
    parts.push(<Part key="s1" geometry={GEO.ring} color={mix(look.scarf, pal.ink, 0.08)} position={[0, 0.44, 0.03]} rotation={[Math.PI / 2 - 0.55, 0, 0]} scale={[0.088, 0.085, 0.22]} />);
  }
  return <>{parts}</>;
}

function Hair({ style, color }: { style: HairStyle; color: string }) {
  const back = style === "receding" ? -0.03 : -0.016;
  const cap = <Part key="cap" geometry={GEO.smooth} color={color} position={[0, 0.024, back]} scale={[0.1, 0.112, 0.111]} />;
  switch (style) {
    case "side_part":
      return <>{cap}<Part geometry={GEO.sphere} color={color} position={[0.035, 0.085, 0.055]} rotation={[0.3, 0, -0.5]} scale={[0.07, 0.03, 0.05]} /></>;
    case "curly":
      return (
        <>
          <Part geometry={GEO.smooth} color={color} position={[0, 0.03, -0.02]} scale={[0.108, 0.115, 0.115]} />
          {CURLS.map(([x, y, z], i) => <Part key={i} geometry={GEO.ico} color={color} position={[x, y, z]} scale={0.04} />)}
        </>
      );
    case "long_tied":
      return (
        <>
          {cap}
          <Part geometry={GEO.sphere} color={color} position={[0, 0.03, -0.115]} scale={0.032} />
          <Part geometry={capsule(0.03, 0.15)} color={color} position={[0, -0.07, -0.135]} rotation={[0.35, 0, 0]} />
        </>
      );
    case "bun":
      return <>{cap}<Part geometry={GEO.sphere} color={color} position={[0, 0.085, -0.1]} scale={0.052} /></>;
    case "long_open":
      return <>{cap}<Part geometry={GEO.box} color={color} position={[0, -0.06, -0.06]} scale={[0.2, 0.22, 0.09]} /></>;
    default:
      return cap;
  }
}

const CURLS: [number, number, number][] = [
  [-0.07, 0.08, 0.02], [0, 0.11, 0.03], [0.07, 0.08, 0.02], [-0.085, 0.03, -0.04], [0.085, 0.03, -0.04],
  [-0.05, 0.1, -0.06], [0.05, 0.1, -0.06], [0, 0.07, -0.1], [-0.04, 0.12, 0.0], [0.04, 0.12, 0.0],
];

function Glasses({ ink }: { ink: string }) {
  return (
    <group position={[0, 0.014, 0.103]}>
      {[-1, 1].map((s) => <Part key={s} geometry={GEO.ring} color={ink} position={[s * 0.035, 0, 0]} scale={[0.024, 0.02, 0.024]} outline={false} />)}
      <Part geometry={GEO.box} color={ink} scale={[0.022, 0.004, 0.004]} outline={false} />
    </group>
  );
}

/** A hand: palm, four fingers of different lengths with a slight natural curl, and a thumb. */
const FINGERS: [number, number][] = [[-0.022, 0.03], [-0.0075, 0.036], [0.0075, 0.034], [0.022, 0.027]];
export function Hand({ side, skin }: { side: 1 | -1; skin: string }) {
  return (
    <group>
      <Part geometry={capsule(0.009, 0.012)} color={skin} position={[0, -0.002, 0]} rotation={[0, 0, Math.PI / 2]} scale={[1.6, 2.4, 1.1]} outline={false} />
      <Part geometry={roundedBox(0.062, 0.062, 0.024, 0.01)} color={skin} position={[0, -0.03, 0]} rotation={[Math.PI / 2, 0, 0]} />
      {FINGERS.map(([x, len], i) => (
        <group key={i} position={[x * side, -0.058, 0.002]} rotation={[0.35, 0, 0]}>
          <Part geometry={capsule(0.0078, len * 0.55)} color={skin} position={[0, -len * 0.3, 0]} outline={false} shadow={false} />
          <group position={[0, -len * 0.6, 0]} rotation={[0.45, 0, 0]}>
            <Part geometry={capsule(0.0072, len * 0.38)} color={skin} position={[0, -len * 0.22, 0]} outline={false} shadow={false} />
          </group>
        </group>
      ))}
      <group position={[-side * 0.03, -0.02, 0.008]} rotation={[0.4, 0, side * 0.75]}>
        <Part geometry={capsule(0.0095, 0.028)} color={skin} position={[0, -0.02, 0]} outline={false} shadow={false} />
      </group>
    </group>
  );
}

/** A pen held between thumb and fingers, its tip down toward the page. */
function Pen({ color, ink }: { color: string; ink: string }) {
  return (
    <group position={[0.004, -0.06, 0.02]} rotation={[0.55, 0, 0]}>
      <Part geometry={GEO.cyl} color={color} position={[0, 0.02, 0]} scale={[0.0055, 0.13, 0.0055]} outline={false} />
      <Part geometry={GEO.cone} color={ink} position={[0, -0.05, 0]} rotation={[Math.PI, 0, 0]} scale={[0.0055, 0.014, 0.0055]} outline={false} shadow={false} />
    </group>
  );
}

function Phone({ ink }: { ink: string }) {
  return <Part geometry={GEO.box} color={ink} position={[0, -0.03, 0.02]} rotation={[0, 0, 0]} scale={[0.04, 0.12, 0.012]} />;
}

function Clicker({ ink, accent }: { ink: string; accent: string }) {
  return (
    <group position={[0, -0.03, 0.02]}>
      <Part geometry={GEO.box} color={ink} scale={[0.03, 0.08, 0.02]} />
      <Part geometry={GEO.sphere} color={accent} position={[0, -0.02, 0.011]} scale={0.007} outline={false} />
    </group>
  );
}
