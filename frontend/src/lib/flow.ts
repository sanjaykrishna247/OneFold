import type { AgentKey } from "../api/types";

export type Agent = Exclude<AgentKey, "founder" | "system">;
export interface Flow { pos: Record<Agent, { x: number; y: number }>; edges: [Agent, Agent][] }

export const FLOW_AGENTS: Agent[] = ["ceo", "strategy", "customer_panel", "compliance", "marketing", "pitch", "scheme_matcher", "investor_panel"];
export const CARD = { w: 208, h: 88 };

export const LEVEL_GAP = 150;
const MAX_GAP = 260;

/** The standard team as a tree: the CEO at the top, each department lead below, and who they hand work to. */
export const STANDARD_EDGES: [Agent, Agent][] = [
  ["ceo", "strategy"], ["ceo", "compliance"], ["ceo", "marketing"], ["ceo", "scheme_matcher"],
  ["strategy", "customer_panel"], ["marketing", "pitch"], ["scheme_matcher", "investor_panel"],
];

/** Lays the cards out top to bottom: each card one level below the deepest card that sends it work,
 *  and the cards of a level spread evenly across the width. */
export function layoutTree(edges: [Agent, Agent][], width: number, height = 0): Flow["pos"] {
  const depth = new Map<Agent, number>(FLOW_AGENTS.map((a) => [a, 0]));
  for (let pass = 0; pass < FLOW_AGENTS.length; pass++) {
    for (const [from, to] of edges) depth.set(to, Math.max(depth.get(to)!, depth.get(from)! + 1));
  }
  const linked = new Set(edges.flat());
  const maxDepth = Math.max(0, ...FLOW_AGENTS.filter((a) => linked.has(a)).map((a) => depth.get(a)!));
  // Cards outside the flow sit on a row of their own at the bottom.
  const level = (a: Agent) => (linked.has(a) ? depth.get(a)! : maxDepth + 1);
  const rows = new Map<number, Agent[]>();
  FLOW_AGENTS.forEach((a) => rows.set(level(a), [...(rows.get(level(a)) ?? []), a]));
  const pos = {} as Flow["pos"];
  // A level that is too wide for the board wraps onto extra lines, so no card runs off the edge.
  const perLine = Math.max(1, Math.floor((width - 16) / (CARD.w + 16)));
  const lines: Agent[][] = [];
  for (const [row, agents] of [...rows].sort(([p], [q]) => p - q)) {
    // Keep children under their parents: order a row by where its senders sit.
    const parentX = (a: Agent) => {
      const parents = edges.filter(([, t]) => t === a).map(([f]) => pos[f]?.x ?? 0);
      return parents.length ? parents.reduce((s, x) => s + x, 0) / parents.length : FLOW_AGENTS.indexOf(a) * 10;
    };
    const ordered = row === 0 ? agents : [...agents].sort((p, q) => parentX(p) - parentX(q));
    for (let i = 0; i < ordered.length; i += perLine) {
      const line = ordered.slice(i, i + perLine);
      const slot = Math.max(CARD.w + 16, Math.min(width / line.length, (width - 16) / line.length));
      const start = Math.max(8, (width - slot * line.length) / 2);
      line.forEach((a, j) => (pos[a] = { x: Math.round(start + slot * j + (slot - CARD.w) / 2), y: 0 }));
      lines.push(line);
    }
  }
  // Spread the lines down the whole board: the gap grows with the board's height, within limits,
  // and whatever height is left over is split above and below so the tree sits in the middle.
  const top = 36, bottom = 40;
  const room = height - top - bottom - CARD.h;
  const gap = lines.length > 1 && height ? Math.min(MAX_GAP, Math.max(LEVEL_GAP, room / (lines.length - 1))) : LEVEL_GAP;
  const used = gap * (lines.length - 1);
  const y0 = height ? top + Math.max(0, (room - used) / 2) : 32;
  lines.forEach((line, i) => line.forEach((a) => (pos[a].y = Math.round(y0 + i * gap))));
  return pos;
}

export function standardFlow(width = 1000, height = 0): Flow {
  return { pos: layoutTree(STANDARD_EDGES, width, height), edges: STANDARD_EDGES.map((e) => [...e] as [Agent, Agent]) };
}

/** Step numbers along the flow (Kahn's algorithm). Agents outside the flow get no number. */
export function flowOrder(flow: Flow): Partial<Record<Agent, number>> {
  const linked = new Set(flow.edges.flat());
  const incoming = new Map(FLOW_AGENTS.map((a) => [a, 0]));
  flow.edges.forEach(([, to]) => incoming.set(to, (incoming.get(to) ?? 0) + 1));
  const queue = FLOW_AGENTS.filter((a) => linked.has(a) && !incoming.get(a));
  const order: Partial<Record<Agent, number>> = {};
  let n = 1;
  while (queue.length) {
    const a = queue.shift()!;
    order[a] = n++;
    for (const [from, to] of flow.edges) if (from === a) { incoming.set(to, incoming.get(to)! - 1); if (!incoming.get(to)) queue.push(to); }
  }
  return order;
}

/** True when a link from `from` to `to` would lead back to `from`, which would make the flow a loop. */
export function makesLoop(flow: Flow, from: Agent, to: Agent): boolean {
  const seen = new Set<Agent>();
  const walk = (a: Agent): boolean => a === from || (!seen.has(a) && (seen.add(a), flow.edges.some(([f, t]) => f === a && walk(t))));
  return walk(to);
}

const key = (company: number) => `onefold-flow-tree-${company}`;
export function loadFlow(company: number, width = 1000): Flow {
  try {
    const saved = JSON.parse(localStorage.getItem(key(company)) ?? "null") as Flow | null;
    if (saved && FLOW_AGENTS.every((a) => saved.pos[a])) return saved;
  } catch {
    // A broken or blocked store falls back to the standard flow.
  }
  return standardFlow(width);
}
/** Squeezes the cards sideways, keeping their arrangement, when the board is too narrow for them. */
export function fitToWidth(flow: Flow, width: number): Flow {
  const xs = FLOW_AGENTS.map((a) => flow.pos[a].x);
  const min = Math.min(...xs), max = Math.max(...xs);
  if (max + CARD.w + 16 <= width && min >= 8) return flow;
  const room = Math.max(0, width - CARD.w - 32);
  const pos = { ...flow.pos };
  for (const a of FLOW_AGENTS) pos[a] = { ...pos[a], x: Math.round(16 + (max > min ? ((pos[a].x - min) / (max - min)) * room : room / 2)) };
  return { ...flow, pos };
}

/** How to spread an arranged tree down the board: rows are moved apart (or together) so the tree fills
 *  the board's height, centred, never further apart than the standard tree's widest gap. */
export interface VerticalFit { min: number; scale: number; y0: number }
export const NO_FIT: VerticalFit = { min: 0, scale: 1, y0: 0 };

export function verticalFit(flow: Flow, height: number): VerticalFit {
  const ys = FLOW_AGENTS.map((a) => flow.pos[a].y);
  const min = Math.min(...ys), extent = Math.max(...ys) - min;
  const top = 36, bottom = 40, room = height - top - bottom - CARD.h;
  if (!height || room <= 0 || extent <= 0) return NO_FIT;
  // Count real rows (cards within half a card's height share a row), so fitting a fitted tree changes nothing.
  const rows = [...ys].sort((p, q) => p - q).reduce((n, y, i, all) => n + (i && y - all[i - 1] > CARD.h / 2 ? 1 : 0), 1);
  const levels = Math.max(1, rows - 1);
  const scale = Math.min(room / extent, (MAX_GAP * levels) / extent);
  return { min, scale, y0: top + Math.max(0, (room - extent * scale) / 2) };
}

export function applyFit(flow: Flow, fit: VerticalFit): Flow {
  if (fit === NO_FIT) return flow;
  const pos = { ...flow.pos };
  for (const a of FLOW_AGENTS) pos[a] = { ...pos[a], y: Math.round(fit.y0 + (pos[a].y - fit.min) * fit.scale) };
  return { ...flow, pos };
}

/** True once the founder has moved a card or changed a link; until then the tree follows the board's width. */
export function hasSavedFlow(company: number): boolean {
  try {
    return localStorage.getItem(key(company)) !== null;
  } catch {
    return false;
  }
}
export function saveFlow(company: number, flow: Flow) {
  try {
    localStorage.setItem(key(company), JSON.stringify(flow));
  } catch {
    // The flow still works for this visit.
  }
}
