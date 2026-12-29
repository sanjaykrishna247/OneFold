/**
 * Shared pieces for the 3D office: colours read from the CSS tokens (no hex in components),
 * one geometry per shape and one material per colour, and a mesh that draws the rust hover outline.
 */
import { createContext, useContext, type ReactNode } from "react";
import * as THREE from "three";

const TOKENS = [
  "ink", "paper", "sheet", "wash", "frame", "folder", "rule", "stamp", "seal", "brass", "flag", "marketing", "pitch",
  "skin-1", "skin-2", "skin-3", "skin-4", "skin-5", "skin-6", "hair-black", "hair-brown", "hair-grey",
  "walnut", "walnut-dark", "customers", "investors", "sky-morning", "sky-day", "sky-evening", "sky-night", "sticky",
] as const;
export type Token = (typeof TOKENS)[number];
export type Palette = Record<Token, string>;

/** Reads the Stone palette once; mix() blends two of its colours for shades that have no token of their own. */
export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(TOKENS.map((t) => [t, css.getPropertyValue(`--${t}`).trim() || "#888888"])) as Palette;
}
export const mix = (a: string, b: string, amount: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), amount).getHexString()}`;

const materials = new Map<string, THREE.Material>();
/** One flat-shaded material per colour, so the office has the low-poly look and few GPU state changes. */
export function mat(color: string, kind: "matte" | "soft" | "glow" | "glass" | "metal" = "matte") {
  const key = `${kind}:${color}`;
  let m = materials.get(key);
  if (!m) {
    if (kind === "glow") m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    else if (kind === "soft") m = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0 });
    else if (kind === "glass") m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.38, roughness: 0.1, metalness: 0 });
    else m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: kind === "metal" ? 0.45 : 0.88, metalness: kind === "metal" ? 0.35 : 0 });
    materials.set(key, m);
  }
  return m;
}

/** Unit shapes, scaled per use. Low segment counts keep the faceted, friendly style. */
export const GEO = {
  sphere: new THREE.SphereGeometry(1, 14, 10),
  smooth: new THREE.SphereGeometry(1, 32, 24),
  ico: new THREE.IcosahedronGeometry(1, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.CylinderGeometry(0.72, 1, 1, 12),
  disc: new THREE.CylinderGeometry(1, 1, 1, 28),
  ring: new THREE.TorusGeometry(1, 0.18, 6, 16),
  plane: new THREE.PlaneGeometry(1, 1),
};

const capsules = new Map<string, THREE.CapsuleGeometry>();
export function capsule(radius: number, length: number) {
  const key = `${radius}:${length}`;
  let g = capsules.get(key);
  if (!g) { g = new THREE.CapsuleGeometry(radius, length, 6, 16); capsules.set(key, g); }
  return g;
}

const rounded = new Map<string, THREE.BufferGeometry>();
/** A box with softened edges (for seats, cushions and table tops). */
export function roundedBox(w: number, h: number, d: number, r = 0.03) {
  const key = `${w}:${h}:${d}:${r}`;
  let g = rounded.get(key);
  if (!g) {
    const s = new THREE.Shape();
    const x = w / 2 - r, y = d / 2 - r;
    s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -y);
    s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, d / 2, x, d / 2); s.lineTo(-x, d / 2);
    s.quadraticCurveTo(-w / 2, d / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -d / 2, -x, -d / 2);
    const e = new THREE.ExtrudeGeometry(s, { depth: h - 2 * Math.min(r, h / 2.2), bevelEnabled: true, bevelThickness: Math.min(r, h / 2.2), bevelSize: r * 0.6, bevelSegments: 2, curveSegments: 3 });
    e.rotateX(-Math.PI / 2);
    e.center();
    g = e;
    rounded.set(key, g);
  }
  return g;
}

/** Whether the figure or object this mesh belongs to is hovered or focused. */
export const Hover = createContext<{ on: boolean; color: string }>({ on: false, color: "" });
/** Inside a person, matte parts are smooth-shaded, so skin and cloth read as soft rather than faceted. */
export const Soft = createContext(false);

type V3 = [number, number, number];
export interface PartProps {
  geometry: THREE.BufferGeometry; color: string; kind?: Parameters<typeof mat>[1];
  position?: V3; rotation?: V3; scale?: V3 | number; shadow?: boolean; outline?: boolean; children?: ReactNode;
}

/** One mesh of the office. It casts a soft shadow and, when its owner is hovered, a rust outline. */
export function Part({ geometry, color, kind = "matte", position, rotation, scale, shadow, outline = true, children }: PartProps) {
  const hover = useContext(Hover);
  if (useContext(Soft) && kind === "matte") kind = "soft";
  // Tiny parts (eyes, cups, book spines) cast no shadow: the shadow pass costs a draw call per mesh.
  const size = typeof scale === "number" ? scale : scale ? Math.max(...scale) : 1;
  shadow ??= size > 0.06 || geometry.boundingSphere === null || (geometry.boundingSphere?.radius ?? 1) * size > 0.06;
  return (
    <mesh geometry={geometry} material={mat(color, kind)} position={position} rotation={rotation} scale={scale} castShadow={shadow} receiveShadow>
      {hover.on && outline && <Shell geometry={geometry} scale={scale} color={hover.color} />}
      {children}
    </mesh>
  );
}

const OUTLINE = 0.016; // metres
/** The hover outline: the same shape drawn from the inside in rust, grown by a fixed margin on every side. */
function Shell({ geometry, scale, color }: { geometry: THREE.BufferGeometry; scale?: V3 | number; color: string }) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const half = geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const s = typeof scale === "number" ? [scale, scale, scale] : scale ?? [1, 1, 1];
  const grow = (i: 0 | 1 | 2) => 1 + OUTLINE / Math.max(1e-4, half.getComponent(i) * s[i]);
  let m = materials.get(`shell:${color}`);
  if (!m) { m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }); materials.set(`shell:${color}`, m); }
  return <mesh geometry={geometry} material={m} scale={[grow(0), grow(1), grow(2)]} />;
}

/** Draws a canvas once and hands it to three as a texture (whiteboard, clock face, window sky, easel chart). */
export function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const UI_FONT = '"Familjen Grotesk Variable", system-ui, sans-serif';
export const DOC_FONT = '"Source Serif 4 Variable", Georgia, serif';
