/**
 * What the 3D office shows, worked out from the same data as the minutes (docs/boardroom.md).
 * Pure functions plus one hook that notices new lines arriving, so a figure only "speaks"
 * for lines written while the founder is watching, never for the history on first load.
 */
import { useEffect, useRef, useState } from "react";
import type { AgentKey, AgentMessage, Call, Company, Output } from "../api/types";
import { seatName } from "./boardroom";

/** The departments with a figure in the office. Schemes has no desk yet. */
export const OFFICE_SEATS = ["ceo", "strategy", "compliance", "marketing", "pitch", "customer_panel", "investor_panel"] as const;
export type OfficeSeat = (typeof OFFICE_SEATS)[number];
export const hasSeat = (agent: AgentKey | null | undefined): agent is OfficeSeat => OFFICE_SEATS.includes(agent as OfficeSeat);

/** The lines a department says out loud: stage lines and replies, never system or founder lines. */
const SPOKEN = new Set(["proposal", "flag", "revision", "question", "note", "reply"]);

export function firstWords(text: string, count = 12) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  return words.length > count ? `${words.slice(0, count).join(" ")}…` : words.join(" ");
}

/** How long a speech bubble stays: long enough to read twelve words, never more than nine seconds. */
export const speechSeconds = (text: string) => Math.min(9, Math.max(4, firstWords(text).split(" ").length * 0.5));

/** Departments working right now: the one running a stage, and any writing a reply. */
export function thinkingAgents(company: Company, messages: AgentMessage[]): AgentKey[] {
  const out = new Set<AgentKey>();
  if (company.running && !company.paused) out.add(company.running);
  for (const m of messages) if (m.kind === "thinking" && m.meta.state === "thinking") out.add(m.agent);
  return [...out];
}

/** Departments running a tool right now (checking sources, reading a page): they look down at their laptop. */
export function toolingAgents(messages: AgentMessage[]): AgentKey[] {
  return [...new Set(messages.filter((m) => m.kind === "thinking" && m.meta.tool).map((m) => m.agent))];
}

/** The window follows the founder's own clock. */
export type Sky = "morning" | "day" | "evening" | "night";
export function skyFor(hour: number): Sky {
  if (hour >= 6 && hour < 10) return "morning";
  if (hour >= 10 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "evening";
  return "night";
}

/** A live call keeps the CEO on the phone. */
export const onCall = (call: Call | null) => Boolean(call?.active);

export interface SceneSummary { speaking: AgentKey | null; thinking: AgentKey[]; waiting: number; call: boolean }

/** The scene's description for screen readers: who has the floor and what is on the table. */
export function sceneLabel({ speaking, thinking, waiting, call }: SceneSummary) {
  const parts = ["The boardroom, seen from your chair at the head of the table"];
  if (speaking) parts.push(`${seatName(speaking)} is speaking`);
  else if (thinking.length) parts.push(`${thinking.map(seatName).join(" and ")} ${thinking.length === 1 ? "is" : "are"} preparing an answer`);
  else parts.push("nobody is speaking");
  if (call) parts.push("the CEO is on a call with you");
  parts.push(waiting ? `${waiting} ${waiting === 1 ? "document waits" : "documents wait"} for your decision` : "nothing waits for your decision");
  return parts.map((p) => `${p[0].toUpperCase()}${p.slice(1)}.`).join(" ");
}

/** A line spoken in the room. `to` is who it is said to: you, or a colleague the speaker turns to.
 * `flag` marks a warning (people look concerned); `output` is the document it is about.
 * `relay` marks a department putting your question to another one before that one answers you. */
export interface Speech { id: number; agent: AgentKey; to: AgentKey; words: string; until: number; flag: boolean; output: number | null; relay?: boolean }

/** Names a department goes by when another one speaks to it, as in "Legal, can we say organic?". */
const CALLED: [OfficeSeat, RegExp][] = [
  ["ceo", /\bceo\b/i], ["strategy", /\b(planner|strategy)\b/i], ["compliance", /\b(compliance|legal)\b/i], ["marketing", /\bmarketing\b/i],
  ["pitch", /\bpitch (team|desk|agent)\b|^pitch\b/i], ["customer_panel", /\bcustomer panel\b/i], ["investor_panel", /\binvestor panel\b/i],
];

/** Who a line is said to. A reply answers you. A stage line that names a colleague in its first words is
 * said to that colleague; everything else is reported to you, at the head of the table. */
export function addressee(m: AgentMessage): AgentKey {
  if (m.kind === "reply") return "founder";
  const opening = m.text.split(/[.?!]/)[0].slice(0, 80);
  const named = CALLED.find(([who, rx]) => who !== m.agent && rx.test(opening));
  return named ? named[0] : "founder";
}

/** How one department puts your question to another, from what you wrote after "ask Legal". */
export function relayWords(name: string, text: string, fallback: string) {
  // A mention becomes a stand-in word, so "ask @Legal if …" and "ask legal if …" read the same.
  const after = text.replace(/@[\w-]+(?:[ _](?:panel|matcher))?/g, "@")
    .match(/\b(?:ask|tell|get|have|check with)\s+(?:the\s+|our\s+)?(?:@|\w+(?:\s+(?:panel|team|agent|desk))?)\s*[,:]?\s*(.*)$/i)?.[1]?.trim() || fallback;
  const words = firstWords(after.replace(/[?.!]+$/, ""), 10).replace(/…$/, "");
  const [lead, ...rest] = words.split(" ");
  const tail = rest.join(" ");
  const cut = words !== firstWords(after, 99).replace(/[?.!]+$/, "") ? "…" : "";
  switch (lead?.toLowerCase()) {
    case "whether": case "if": return `${name}, can you tell us ${lead.toLowerCase()} ${tail}${cut}?`;
    case "to": return `${name}, can you ${tail}${cut}?`;
    case "about": case "for": return `${name}, a question ${lead.toLowerCase()} ${tail}${cut}.`;
    default: return words ? `${name}, over to you: ${words}${cut}` : `${name}, over to you.`;
  }
}

/** "@Marketing ask Legal …": Marketing turns to Legal and asks, then Legal answers you. */
export function relayOf(m: AgentMessage, now: number): Speech | null {
  const from = m.meta.handoff_from, to = m.meta.agent;
  if (m.agent !== "founder" || m.kind !== "message" || !hasSeat(from) || !hasSeat(to) || from === to) return null;
  return { id: -m.id, agent: from, to, words: relayWords(seatName(to), m.text, String(m.meta.route_text || "")), until: now + RELAY_S * 1000, flag: false, output: null, relay: true };
}
export interface OfficeEvents {
  speech: Speech | null;
  /** The founder leans in after sending a message; the department asked looks at them. */
  lean: { agent: AgentKey | null; until: number } | null;
  /** Documents approved while watching: the stamp lands, then the sheet goes to the tray. */
  approvals: { id: number; at: number }[];
  /** A founder note just saved, pinned to the whiteboard for a few seconds. */
  sticky: { id: number; text: string; until: number } | null;
}

const LEAN_S = 3.5;
/** How long a department takes to put your question to another one. */
const RELAY_S = 3.2;
const STICKY_S = 7;
const STAMP_S = 1.8;

/** Lines that arrived since the last look, oldest first. */
export function arrived(before: Set<number>, messages: AgentMessage[]) {
  return messages.filter((m) => !before.has(m.id));
}

/** A reply is written into its "thinking" placeholder, so a changed kind counts as a new line too. */
function spokenNow(previous: Map<number, string>, m: AgentMessage) {
  const was = previous.get(m.id);
  return SPOKEN.has(m.kind) && m.agent !== "founder" && m.agent !== "system" && was !== m.kind;
}

export function useOfficeEvents(messages: AgentMessage[], outputs: Output[], ready: boolean): OfficeEvents {
  const seen = useRef<Map<number, string> | null>(null);
  const pendingBefore = useRef<Set<number> | null>(null);
  const [events, setEvents] = useState<OfficeEvents>({ speech: null, lean: null, approvals: [], sticky: null });
  // A reply that arrives while a question is still being relayed waits its turn, so nobody talks over anyone.
  const after = useRef<{ speech: Speech; ms: number } | null>(null);
  const speaking = useRef<Speech | null>(null);
  speaking.current = events.speech;

  useEffect(() => {
    if (!ready) return;
    const kinds = new Map(messages.map((m) => [m.id, m.kind]));
    if (!seen.current) { seen.current = kinds; return; }   // the history on first load stays quiet
    const now = Date.now();
    const next: Partial<OfficeEvents> = {};
    for (const m of messages) {
      const fresh = !seen.current.has(m.id);
      if (spokenNow(seen.current, m)) next.speech = { id: m.id, agent: m.agent, to: addressee(m), words: firstWords(m.text), until: now + speechSeconds(m.text) * 1000, flag: m.kind === "flag", output: m.output_id };
      if (fresh && m.agent === "founder" && m.kind === "message") {
        const relay = relayOf(m, now);
        // You look at the department you spoke to; with a relay, at the one that will answer you.
        next.lean = { agent: m.meta.agent ?? m.meta.mentions?.[0] ?? null, until: now + LEAN_S * 1000 };
        if (relay) next.speech = relay;
      }
      if (fresh && m.agent === "founder" && m.kind === "note" && m.meta.note_id) next.sticky = { id: m.id, text: firstWords(m.text, 8), until: now + STICKY_S * 1000 };
      // The department picked by the router is known once its placeholder appears.
      if (fresh && m.kind === "thinking" && next.lean && !next.lean.agent) next.lean = { ...next.lean, agent: m.agent };
    }
    seen.current = kinds;
    const current = speaking.current;
    if (next.speech && !next.speech.relay && current?.relay && current.until > now) {
      after.current = { speech: next.speech, ms: next.speech.until - now };
      delete next.speech;
    }
    if (Object.keys(next).length) setEvents((e) => ({ ...e, ...next }));
  }, [messages, ready]);

  useEffect(() => {
    if (!ready) return;
    const pending = new Set(outputs.filter((o) => o.approval === "pending").map((o) => o.id));
    const before = pendingBefore.current;
    pendingBefore.current = pending;
    if (!before) return;
    const approved = outputs.filter((o) => before.has(o.id) && o.approval === "approved");
    if (approved.length) {
      const now = Date.now();
      setEvents((e) => ({ ...e, approvals: [...e.approvals, ...approved.map((o) => ({ id: o.id, at: now }))] }));
    }
  }, [outputs, ready]);

  // Expire bubbles, leaning, stickies and finished stamps.
  useEffect(() => {
    const ends = [events.speech?.until, events.lean?.until, events.sticky?.until, ...events.approvals.map((a) => a.at + STAMP_S * 1000)]
      .filter((t): t is number => typeof t === "number");
    if (!ends.length) return;
    const wait = Math.max(50, Math.min(...ends) - Date.now());
    const t = setTimeout(() => {
      const now = Date.now();
      const keep = events.speech && events.speech.until > now;
      const queued = !keep ? after.current : null;
      if (queued) after.current = null;
      setEvents((e) => ({
        speech: keep ? e.speech : queued ? { ...queued.speech, until: now + queued.ms } : null,
        lean: e.lean && e.lean.until > now ? e.lean : null,
        sticky: e.sticky && e.sticky.until > now ? e.sticky : null,
        approvals: e.approvals.filter((a) => a.at + STAMP_S * 1000 > now),
      }));
    }, wait);
    return () => clearTimeout(t);
  }, [events]);

  return events;
}

/** Office view or the flat table; the choice is kept on this device. */
export type BoardView = "office" | "simple";
export const VIEW_KEY = "onefold-boardroom-view";
export function savedView(): BoardView {
  try { return localStorage.getItem(VIEW_KEY) === "simple" ? "simple" : "office"; } catch { return "office"; }
}

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
