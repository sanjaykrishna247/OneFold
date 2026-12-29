/** The office furniture and table-top props, all from simple shapes in the Stone palette. */
import { useMemo } from "react";
import { GEO, Part, canvasTexture, mix, roundedBox, UI_FONT, type Palette } from "./kit";

type V3 = [number, number, number];
export const TABLE_Y = 0.74;
export const SEAT_Y = 0.46;

/** An office chair: five-star base on casters, gas lift, seat, backrest and armrests. The chair's
 * own front is +z, so it turns with the person sitting in it. */
export function OfficeChair({ position, facing, pal, head = false }: { position: V3; facing: number; pal: Palette; head?: boolean }) {
  const fabric = head ? mix(pal.stamp, pal.folder, 0.45) : pal.folder;
  const metal = mix(pal.rule, pal.ink, 0.35);
  const back = head ? 0.78 : 0.52;
  return (
    <group position={position} rotation-y={facing}>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return (
          <group key={i} rotation-y={a}>
            <Part geometry={GEO.box} color={metal} kind="metal" position={[0, 0.06, 0.15]} scale={[0.04, 0.035, 0.3]} />
            <Part geometry={GEO.sphere} color={pal.ink} position={[0, 0.03, 0.29]} scale={0.03} />
          </group>
        );
      })}
      <Part geometry={GEO.cyl} color={metal} kind="metal" position={[0, 0.24, 0]} scale={[0.028, 0.34, 0.028]} />
      <Part geometry={roundedBox(0.5, 0.08, 0.48, 0.035)} color={fabric} position={[0, SEAT_Y - 0.04, 0]} />
      <Part geometry={roundedBox(0.48, back, 0.07, 0.035)} color={fabric} position={[0, SEAT_Y + 0.08 + back / 2, -0.25]} rotation={[-0.1, 0, 0]} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Part geometry={GEO.box} color={metal} kind="metal" position={[s * 0.255, SEAT_Y + 0.08, -0.04]} scale={[0.03, 0.17, 0.03]} />
          <Part geometry={roundedBox(0.055, 0.035, 0.27, 0.015)} color={pal.ink} position={[s * 0.255, SEAT_Y + 0.17, -0.02]} />
        </group>
      ))}
    </group>
  );
}

/** The long walnut meeting table on two charcoal panel legs. */
export function MeetingTable({ pal, length, depth }: { pal: Palette; length: number; depth: number }) {
  return (
    <group>
      <Part geometry={roundedBox(length, 0.06, depth, 0.05)} color={pal.walnut} position={[0, TABLE_Y - 0.03, 0]} />
      <Part geometry={GEO.box} color={mix(pal.walnut, pal.ink, 0.35)} position={[0, TABLE_Y - 0.065, 0]} scale={[length - 0.4, 0.02, depth - 0.3]} outline={false} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Part geometry={GEO.box} color={pal.folder} position={[s * (length / 2 - 0.55), (TABLE_Y - 0.06) / 2, 0]} scale={[0.07, TABLE_Y - 0.06, depth - 0.35]} />
          <Part geometry={GEO.box} color={pal.folder} position={[s * (length / 2 - 0.55), 0.015, 0]} scale={[0.14, 0.03, depth - 0.2]} />
        </group>
      ))}
    </group>
  );
}

/** A laptop, open toward whoever sits at `facing`; the screen glows, and Marketing's shows a chart. */
export function Laptop({ position, facing, pal, chart = false }: { position: V3; facing: number; pal: Palette; chart?: boolean }) {
  const screen = useMemo(() => canvasTexture(256, 168, (ctx) => {
    ctx.fillStyle = mix(pal["sky-day"], pal.sheet, 0.55); ctx.fillRect(0, 0, 256, 168);
    if (!chart) {
      ctx.fillStyle = mix(pal.rule, pal.sheet, 0.3);
      for (let i = 0; i < 5; i++) ctx.fillRect(22, 26 + i * 24, 120 + ((i * 47) % 90), 9);
      return;
    }
    ctx.fillStyle = pal.sheet; ctx.fillRect(0, 0, 256, 168);
    [42, 64, 58, 92, 118].forEach((h, i) => { ctx.fillStyle = i === 4 ? pal.stamp : pal.marketing; ctx.fillRect(28 + i * 44, 150 - h, 28, h); });
    ctx.strokeStyle = pal.seal; ctx.lineWidth = 6; ctx.beginPath();
    [[42, 104], [86, 90], [130, 84], [174, 58], [218, 30]].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  }), [chart, pal]);
  const shell = mix(pal.rule, pal.ink, 0.25);
  const keys = useMemo(() => canvasTexture(340, 240, (ctx) => {
    ctx.fillStyle = shell; ctx.fillRect(0, 0, 340, 240);
    // Five rows of keys, a space bar, and a trackpad below.
    ctx.fillStyle = mix(pal.ink, shell, 0.25);
    ctx.beginPath(); ctx.roundRect(14, 10, 312, 128, 6); ctx.fill();
    ctx.fillStyle = mix(pal.ink, pal.folder, 0.5);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 13; c++) { ctx.beginPath(); ctx.roundRect(19 + c * 23.4, 15 + r * 23.5, 19.5, 19.5, 3); ctx.fill(); }
    ctx.fillStyle = mix(pal.ink, shell, 0.25); ctx.fillRect(14, 117, 312, 21);
    ctx.fillStyle = mix(pal.ink, pal.folder, 0.5);
    ctx.beginPath(); ctx.roundRect(19, 120, 60, 16, 3); ctx.fill();
    ctx.beginPath(); ctx.roundRect(98, 120, 144, 16, 3); ctx.fill();
    ctx.beginPath(); ctx.roundRect(261, 120, 60, 16, 3); ctx.fill();
    ctx.fillStyle = mix(shell, pal.sheet, 0.18); ctx.beginPath(); ctx.roundRect(110, 154, 120, 74, 8); ctx.fill();
  }), [pal, shell]);
  return (
    <group position={position} rotation-y={facing}>
      <Part geometry={roundedBox(0.34, 0.016, 0.24, 0.01)} color={shell} kind="metal" position={[0, 0.008, 0]} />
      <mesh position={[0, 0.0166, 0]} rotation-x={-Math.PI / 2}><planeGeometry args={[0.33, 0.233]} /><meshStandardMaterial map={keys} roughness={0.5} /></mesh>
      <group position={[0, 0.016, -0.12]} rotation-x={-0.28}>
        <Part geometry={roundedBox(0.34, 0.012, 0.23, 0.01)} color={shell} kind="metal" position={[0, 0.115, 0]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh position={[0, 0.115, 0.0075]}>
          <planeGeometry args={[0.31, 0.2]} />
          <meshBasicMaterial map={screen} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

export function Cup({ position, pal, color }: { position: V3; pal: Palette; color?: string }) {
  return (
    <group position={position}>
      <Part geometry={GEO.cone} color={color ?? pal.sheet} position={[0, 0.045, 0]} scale={[0.038, 0.09, 0.038]} rotation={[Math.PI, 0, 0]} />
      <Part geometry={GEO.disc} color={pal["walnut-dark"]} position={[0, 0.088, 0]} scale={[0.03, 0.004, 0.03]} outline={false} />
      <Part geometry={GEO.ring} color={color ?? pal.sheet} position={[0.042, 0.05, 0]} scale={[0.02, 0.022, 0.03]} outline={false} />
    </group>
  );
}

export function WaterJug({ position, pal }: { position: V3; pal: Palette }) {
  return (
    <group position={position}>
      <Part geometry={GEO.cyl} color={pal["sky-day"]} kind="glass" position={[0, 0.12, 0]} scale={[0.07, 0.24, 0.07]} shadow={false} />
      <Part geometry={GEO.cyl} color={mix(pal["sky-day"], pal.customers, 0.3)} kind="glass" position={[0, 0.08, 0]} scale={[0.064, 0.15, 0.064]} shadow={false} />
      <Part geometry={GEO.disc} color={pal.folder} position={[0, 0.245, 0]} scale={[0.074, 0.016, 0.074]} />
      {[[0.17, 0.05], [0.14, -0.13]].map(([x, z], i) => (
        <Part key={i} geometry={GEO.cyl} color={pal["sky-day"]} kind="glass" position={[x, 0.05, z]} scale={[0.035, 0.1, 0.035]} shadow={false} />
      ))}
    </group>
  );
}

/** Loose papers; `turn` sets their angle on the table. */
export function Papers({ position, pal, turn = 0, count = 2 }: { position: V3; pal: Palette; turn?: number; count?: number }) {
  return (
    <group position={position} rotation-y={turn}>
      {Array.from({ length: count }, (_, i) => (
        <Part key={i} geometry={GEO.box} color={pal.sheet} position={[i * 0.03, 0.003 + i * 0.004, i * -0.02]} rotation={[0, i * 0.12, 0]} scale={[0.21, 0.003, 0.29]} outline={false} />
      ))}
    </group>
  );
}

export function Notepad({ position, pal, turn = 0, pen = true }: { position: V3; pal: Palette; turn?: number; pen?: boolean }) {
  return (
    <group position={position} rotation-y={turn}>
      <Part geometry={GEO.box} color={pal.sticky} position={[0, 0.006, 0]} scale={[0.16, 0.012, 0.22]} />
      <Part geometry={GEO.box} color={pal.folder} position={[0, 0.013, -0.1]} scale={[0.16, 0.006, 0.025]} outline={false} />
      {[0, 1, 2, 3].map((i) => <Part key={i} geometry={GEO.box} color={pal.rule} position={[0, 0.0125, -0.05 + i * 0.04]} scale={[0.12, 0.002, 0.006]} outline={false} shadow={false} />)}
      {/* A few lines of handwriting already on the page. */}
      {[0, 1, 2].map((i) => <Part key={`w${i}`} geometry={GEO.box} color={pal.ink} position={[-0.01 - (i % 2) * 0.01, 0.0135, -0.06 + i * 0.04]} scale={[0.09 - i * 0.02, 0.001, 0.003]} outline={false} shadow={false} />)}
      {pen && <Part geometry={GEO.cyl} color={pal.stamp} position={[0.1, 0.012, 0.02]} rotation={[Math.PI / 2, 0, 0.3]} scale={[0.008, 0.15, 0.008]} />}
    </group>
  );
}

/** Compliance's stack of law books. */
export function LawBooks({ position, pal, turn = 0 }: { position: V3; pal: Palette; turn?: number }) {
  const covers = [mix(pal.flag, pal.ink, 0.25), pal.seal, pal.walnut, mix(pal.seal, pal.ink, 0.4)];
  return (
    <group position={position} rotation-y={turn}>
      {covers.map((c, i) => (
        <group key={i} position={[0, 0.028 + i * 0.056, 0]} rotation-y={(i % 2 ? 1 : -1) * 0.12}>
          <Part geometry={roundedBox(0.22, 0.052, 0.3, 0.008)} color={c} />
          <Part geometry={GEO.box} color={pal.sheet} position={[0.003, 0, 0.003]} scale={[0.205, 0.042, 0.29]} outline={false} />
          <Part geometry={GEO.box} color={pal.brass} position={[-0.111, 0.005, 0]} scale={[0.004, 0.008, 0.12]} outline={false} shadow={false} />
        </group>
      ))}
    </group>
  );
}

/** Pitch's easel, with the growth chart from the deck. */
export function Easel({ position, facing, pal }: { position: V3; facing: number; pal: Palette }) {
  const board = useMemo(() => canvasTexture(320, 240, (ctx) => {
    ctx.fillStyle = pal.sheet; ctx.fillRect(0, 0, 320, 240);
    ctx.fillStyle = pal.ink; ctx.font = `600 26px ${UI_FONT}`; ctx.fillText("Where we go next", 22, 40);
    ctx.strokeStyle = pal.rule; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(30, 206); ctx.lineTo(296, 206); ctx.stroke();
    ctx.strokeStyle = pal.stamp; ctx.lineWidth = 8; ctx.lineJoin = "round"; ctx.beginPath();
    [[36, 190], [92, 176], [148, 160], [204, 120], [270, 72]].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.fillStyle = pal.stamp; ctx.beginPath(); ctx.arc(270, 72, 9, 0, Math.PI * 2); ctx.fill();
  }), [pal]);
  return (
    <group position={position} rotation-y={facing}>
      {[[-0.32, 0.12], [0.32, 0.12]].map(([x, tilt], i) => (
        <Part key={i} geometry={GEO.box} color={pal.walnut} position={[x, 0.78, 0.06]} rotation={[tilt, 0, x > 0 ? -0.06 : 0.06]} scale={[0.04, 1.6, 0.04]} />
      ))}
      <Part geometry={GEO.box} color={pal.walnut} position={[0, 0.72, -0.2]} rotation={[-0.32, 0, 0]} scale={[0.04, 1.5, 0.04]} />
      <Part geometry={GEO.box} color={pal.walnut} position={[0, 0.68, 0.17]} scale={[0.86, 0.04, 0.1]} />
      <Part geometry={GEO.box} color={pal.folder} position={[0, 1.04, 0.13]} rotation={[-0.12, 0, 0]} scale={[0.86, 0.66, 0.03]} />
      <mesh position={[0, 1.04, 0.148]} rotation={[-0.12, 0, 0]}>
        <planeGeometry args={[0.8, 0.6]} />
        <meshStandardMaterial map={board} roughness={0.9} />
      </mesh>
    </group>
  );
}

/** The customers' sofa. Its seat cushions are at 0.46, the same height as a chair seat. */
export function Sofa({ position, facing, pal }: { position: V3; facing: number; pal: Palette }) {
  const fabric = mix(pal.customers, pal.wash, 0.55);
  const dark = mix(fabric, pal.ink, 0.2);
  return (
    <group position={position} rotation-y={facing}>
      <Part geometry={roundedBox(1.9, 0.26, 0.78, 0.06)} color={dark} position={[0, 0.2, 0]} />
      {[-0.6, 0, 0.6].map((x) => <Part key={x} geometry={roundedBox(0.58, 0.14, 0.66, 0.05)} color={fabric} position={[x, 0.39, 0.04]} />)}
      <Part geometry={roundedBox(1.9, 0.5, 0.2, 0.07)} color={dark} position={[0, 0.55, -0.3]} rotation={[-0.08, 0, 0]} />
      {[-1, 1].map((s) => <Part key={s} geometry={roundedBox(0.16, 0.34, 0.78, 0.06)} color={dark} position={[s * 1.02, 0.4, 0]} />)}
      {[-0.85, 0.85].flatMap((x) => [-0.3, 0.3].map((z) => <Part key={`${x}${z}`} geometry={GEO.cyl} color={pal.walnut} position={[x, 0.04, z]} scale={[0.03, 0.08, 0.03]} />))}
    </group>
  );
}

/** A lounge armchair for guests: a padded seat and back between two wide arms, on slim walnut legs.
 * Its seat cushion is at 0.46, like a chair seat, and its front is +z. */
export function LoungeChair({ position, facing, pal, color }: { position: V3; facing: number; pal: Palette; color: string }) {
  const dark = mix(color, pal.ink, 0.22);
  return (
    <group position={position} rotation-y={facing}>
      <Part geometry={roundedBox(0.74, 0.2, 0.72, 0.05)} color={dark} position={[0, 0.25, 0]} />
      <Part geometry={roundedBox(0.54, 0.12, 0.62, 0.05)} color={color} position={[0, 0.4, 0.04]} />
      <Part geometry={roundedBox(0.74, 0.5, 0.16, 0.06)} color={dark} position={[0, 0.6, -0.29]} rotation={[-0.1, 0, 0]} />
      {[-1, 1].map((s) => <Part key={s} geometry={roundedBox(0.12, 0.3, 0.72, 0.05)} color={dark} position={[s * 0.31, 0.45, 0]} />)}
      {[-0.3, 0.3].flatMap((x) => [-0.28, 0.28].map((z) => (
        <Part key={`${x}${z}`} geometry={GEO.cyl} color={pal.walnut} position={[x, 0.07, z]} rotation={[z * 0.3, 0, -x * 0.3]} scale={[0.022, 0.15, 0.022]} />
      )))}
    </group>
  );
}

/** A low walnut coffee table for a seating group, with cups, a jug and a magazine. Its long side is along x. */
export function CoffeeTable({ position, facing, pal, length = 1.3 }: { position: V3; facing: number; pal: Palette; length?: number }) {
  return (
    <group position={position} rotation-y={facing}>
      <Part geometry={roundedBox(length, 0.04, 0.56, 0.2)} color={pal.walnut} position={[0, 0.4, 0]} />
      <Part geometry={roundedBox(length - 0.2, 0.02, 0.4, 0.15)} color={pal["walnut-dark"]} position={[0, 0.12, 0]} outline={false} />
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
        <Part key={`${sx}${sz}`} geometry={GEO.cyl} color={pal.ink} kind="metal" position={[sx * (length / 2 - 0.12), 0.2, sz * 0.18]} scale={[0.016, 0.4, 0.016]} outline={false} />
      )))}
      <Cup position={[-length / 2 + 0.25, 0.42, 0.08]} pal={pal} />
      <Cup position={[0.05, 0.42, 0.12]} pal={pal} color={pal.sticky} />
      <Cup position={[length / 2 - 0.22, 0.42, 0.06]} pal={pal} color={pal.stamp} />
      <Papers position={[0.28, 0.42, -0.08]} pal={pal} turn={0.3} count={1} />
      <Part geometry={GEO.box} color={pal.customers} position={[-0.25, 0.425, -0.1]} rotation={[0, -0.2, 0]} scale={[0.2, 0.008, 0.27]} outline={false} />
    </group>
  );
}

/** The investors' round side table, with coffee. */
export function SideTable({ position, pal }: { position: V3; pal: Palette }) {
  return (
    <group position={position}>
      <Part geometry={GEO.disc} color={pal.walnut} position={[0, 0.72, 0]} scale={[0.5, 0.04, 0.5]} />
      <Part geometry={GEO.cyl} color={pal.folder} position={[0, 0.36, 0]} scale={[0.04, 0.7, 0.04]} />
      <Part geometry={GEO.disc} color={pal.folder} position={[0, 0.015, 0]} scale={[0.28, 0.03, 0.28]} />
      <Cup position={[-0.18, 0.74, 0.12]} pal={pal} />
      <Cup position={[0.2, 0.74, 0.08]} pal={pal} color={pal.sticky} />
      <Cup position={[0.02, 0.74, -0.2]} pal={pal} />
      <Papers position={[0.05, 0.74, 0.0]} pal={pal} turn={0.5} count={1} />
    </group>
  );
}

export function Bookshelf({ position, pal }: { position: V3; pal: Palette }) {
  const colours = [pal.stamp, pal.seal, pal.brass, pal.marketing, pal.walnut, pal.customers, pal.folder, pal.investors, pal.flag];
  const shelves = [0.42, 0.86, 1.3, 1.74];
  return (
    <group position={position}>
      <Part geometry={GEO.box} color={pal["walnut-dark"]} position={[0, 1.0, -0.15]} scale={[1.2, 2.0, 0.03]} />
      {[-1, 1].map((s) => <Part key={s} geometry={GEO.box} color={pal.walnut} position={[s * 0.6, 1.0, 0]} scale={[0.05, 2.0, 0.34]} />)}
      {[0.03, ...shelves, 1.98].map((y) => <Part key={y} geometry={GEO.box} color={pal.walnut} position={[0, y, 0]} scale={[1.2, 0.04, 0.34]} />)}
      {shelves.slice(0, 3).flatMap((y, row) => {
        let x = -0.52;
        return Array.from({ length: 6 + row }, (_, i) => {
          const w = 0.05 + ((i * 7 + row * 3) % 4) * 0.015;
          const h = 0.24 + ((i * 5 + row) % 3) * 0.04;
          const lean = i === 5 + row ? -0.25 : 0;
          const at = x + w / 2;
          x += w + 0.012;
          if (at > 0.5) return null;
          return <Part key={`${row}-${i}`} geometry={GEO.box} color={colours[(i + row * 2) % colours.length]} position={[at, y + 0.02 + h / 2, 0.01]} rotation={[0, 0, lean]} scale={[w, h, 0.24]} />;
        });
      })}
      <Part geometry={GEO.sphere} color={pal.sticky} position={[0.3, 1.86, 0.02]} scale={[0.09, 0.08, 0.09]} />
    </group>
  );
}

export function CoffeeStation({ position, pal }: { position: V3; pal: Palette }) {
  return (
    <group position={position}>
      <Part geometry={roundedBox(1.3, 0.86, 0.5, 0.02)} color={pal.folder} position={[0, 0.43, 0]} />
      <Part geometry={GEO.box} color={pal.walnut} position={[0, 0.88, 0]} scale={[1.36, 0.04, 0.56]} />
      {[-0.33, 0.33].map((x) => <Part key={x} geometry={GEO.box} color={mix(pal.folder, pal.sheet, 0.12)} position={[x, 0.45, 0.252]} scale={[0.6, 0.78, 0.01]} outline={false} />)}
      <group position={[-0.28, 0.9, -0.02]}>
        <Part geometry={roundedBox(0.32, 0.4, 0.3, 0.03)} color={pal.ink} position={[0, 0.2, 0]} />
        <Part geometry={GEO.box} color={mix(pal.rule, pal.ink, 0.3)} kind="metal" position={[0, 0.3, 0.16]} scale={[0.2, 0.08, 0.04]} />
        <Cup position={[0, 0.02, 0.1]} pal={pal} />
      </group>
      <Part geometry={GEO.cyl} color={mix(pal.rule, pal.ink, 0.2)} kind="metal" position={[0.12, 1.0, 0]} scale={[0.08, 0.2, 0.08]} />
      <Part geometry={GEO.cyl} color={pal.sheet} kind="glass" position={[0.34, 0.97, 0.04]} scale={[0.06, 0.14, 0.06]} />
      {[0.46, 0.54].map((x, i) => <Cup key={x} position={[x, 0.9, -0.1 + i * 0.12]} pal={pal} color={i ? pal.stamp : pal.sheet} />)}
    </group>
  );
}

/** A tall leafy plant in a terracotta pot, for the corner. */
export function Plant({ position, pal }: { position: V3; pal: Palette }) {
  const pot = mix(pal.stamp, pal.wash, 0.25);
  const leaves: [number, number, number, number][] = [
    [0, 1.15, 0, 0.28], [-0.18, 0.95, 0.08, 0.24], [0.18, 0.92, -0.06, 0.24], [0.06, 0.8, 0.2, 0.22],
    [-0.1, 1.38, -0.08, 0.2], [0.14, 1.3, 0.1, 0.18], [-0.2, 0.74, -0.14, 0.18],
  ];
  return (
    <group position={position}>
      <Part geometry={GEO.cone} color={pot} position={[0, 0.2, 0]} scale={[0.24, 0.4, 0.24]} rotation={[Math.PI, 0, 0]} />
      <Part geometry={GEO.disc} color={pal["walnut-dark"]} position={[0, 0.39, 0]} scale={[0.2, 0.02, 0.2]} />
      <Part geometry={GEO.cyl} color={pal["walnut-dark"]} position={[0, 0.7, 0]} scale={[0.025, 0.7, 0.025]} />
      {leaves.map(([x, y, z, s], i) => (
        <Part key={i} geometry={GEO.ico} color={i % 2 ? pal.seal : mix(pal.seal, pal.sticky, 0.28)} position={[x, y, z]} scale={[s, s * 0.8, s]} rotation={[i, i * 2, 0]} />
      ))}
    </group>
  );
}
