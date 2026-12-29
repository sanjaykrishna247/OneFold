/** Boardroom rules the page needs before it talks to the server. The server checks all of them again. */
import type { AgentKey, AgentMessage, Company, NoteTag, Output } from "../api/types";
import { serverDate } from "./format";

export type PadMode = "message" | "note";
export const LIMIT: Record<PadMode, number> = { message: 1000, note: 300 };

export const PAD: Record<PadMode, { placeholder: string; button: string; hint: string }> = {
  message: {
    placeholder: "Ask your team, e.g. @Marketing make the tagline friendlier",
    button: "Send",
    hint: "Enter sends. Shift+Enter starts a new line. Type @ to name a department.",
  },
  note: {
    placeholder: "Something your team should remember, e.g. Budget is ₹2 lakh",
    button: "Save note",
    hint: "Notes shape future work and new versions. Documents you approved stay as they are.",
  },
};

/** Every page load starts in Message mode with an empty pad. */
export const initialPad = () => ({ mode: "message" as PadMode, text: "", chip: null as AgentKey | null });

/** The seats around the table, clockwise from the founder's right. */
export const SEATS: { agent: AgentKey; name: string; role: string }[] = [
  { agent: "ceo", name: "CEO", role: "Runs the plan" },
  { agent: "strategy", name: "Planner", role: "Plan, customers, canvas" },
  { agent: "compliance", name: "Compliance", role: "Legal, licences" },
  { agent: "marketing", name: "Marketing", role: "Brand, launch" },
  { agent: "pitch", name: "Pitch", role: "Deck, logo" },
  { agent: "customer_panel", name: "Customer panel", role: "Five buyers" },
  { agent: "investor_panel", name: "Investor panel", role: "Three investors" },
];

export const seatName = (agent: AgentKey) =>
  SEATS.find((s) => s.agent === agent)?.name ?? (agent === "scheme_matcher" ? "Schemes" : agent === "founder" ? "You" : "The team");

export const TAG_LABEL: Record<NoteTag, string> = { fact: "Fact", constraint: "Constraint", preference: "Preference", decision: "Decision" };

/** "Keep it under 1000 characters" once the draft is too long, else null. Empty drafts just disable the button. */
export function limitError(text: string, mode: PadMode): string | null {
  return text.trim().length > LIMIT[mode] ? `Keep it under ${LIMIT[mode]} characters` : null;
}

export const canSend = (text: string, mode: PadMode) => text.trim().length > 0 && !limitError(text, mode);

/** The "@query" being typed just before the cursor, if any: opens the agent picker. */
export function mentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor);
  const match = /(^|[\s(])@([\w ]{0,16})$/.exec(before);
  if (!match || match[2].includes("  ")) return null;
  return { start: before.length - match[2].length - 1, query: match[2].toLowerCase() };
}

export function pickable(query: string) {
  const q = query.trim().toLowerCase();
  return SEATS.filter((s) => !q || s.name.toLowerCase().startsWith(q) || s.role.toLowerCase().includes(q) || s.agent.startsWith(q));
}

/** Removes the "@query" that opened the picker, once an agent is chosen as a chip. */
export function dropMention(text: string, start: number, cursor: number) {
  return (text.slice(0, start) + text.slice(cursor)).replace(/^\s+/, "");
}

/** Who has the floor: the department working on a stage, else the one writing a reply. */
export function speaker(company: Company, messages: AgentMessage[]): AgentKey | null {
  if (company.running && !company.paused) return company.running;
  const live = messages.find((m) => m.kind === "thinking" && m.meta.state === "thinking");
  return live?.agent ?? null;
}

export function deskCounts(outputs: Output[]) {
  const counts = new Map<AgentKey, { filed: number; waiting: number }>();
  for (const o of outputs) {
    const c = counts.get(o.agent) ?? { filed: 0, waiting: 0 };
    c.filed += 1;
    if (o.approval === "pending") c.waiting += 1;
    counts.set(o.agent, c);
  }
  return counts;
}

export const dayHeading = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(serverDate(iso));

export function waitedWords(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - serverDate(iso).getTime()) / 60000));
  if (minutes < 1) return "just filed";
  if (minutes < 60) return `waiting ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `waiting ${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.round(hours / 24);
  return `waiting ${days} ${days === 1 ? "day" : "days"}`;
}

export function examples(company: Company): { chip: AgentKey; text: string }[] {
  return [
    company.sector === "food"
      ? { chip: "compliance", text: "do I need FSSAI before selling online?" }
      : { chip: "compliance", text: "do I need GST registration before my first sale?" },
    { chip: "marketing", text: "give me three tagline ideas" },
    { chip: "strategy", text: "who should my first ten customers be?" },
  ];
}

/** A key per send, so a double click or a retry after a lost answer is not saved twice. */
export const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
