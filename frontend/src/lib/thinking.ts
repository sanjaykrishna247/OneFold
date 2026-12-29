/**
 * Keeps a department's "preparing an answer" line on screen for a moment, even when the reply is
 * written almost at once (a cached or template answer). Without it the line can be replaced before
 * the page ever draws it, and the founder never sees that someone took up the question.
 */
import { useEffect, useMemo, useReducer, useRef } from "react";
import type { AgentMessage } from "../api/types";
import { seatName } from "./boardroom";

/** The shortest time a "preparing an answer" line stays in the minutes. */
export const MIN_THINKING_MS = 1800;

/** Lines the page has just created (from the send response), so they count as seen thinking at once. */
const created = new Map<number, number>();
export function markThinking(id: number, at = Date.now()) { if (!created.has(id)) created.set(id, at); }

/** Shows a reply (or a failure) as still "preparing" until its line has been on screen for MIN_THINKING_MS. */
export function holdThinking(messages: AgentMessage[], seen: Map<number, number>, now: number): AgentMessage[] {
  return messages.map((m) => {
    const since = seen.get(m.id);
    if (since === undefined || m.kind === "thinking" || now - since >= MIN_THINKING_MS) return m;
    if (m.kind !== "reply" && m.kind !== "failed") return m;
    return { ...m, kind: "thinking", text: `${seatName(m.agent)} is preparing an answer…`, meta: { ...m.meta, state: "thinking" } };
  });
}

export function useThinkingHold(messages: AgentMessage[]): AgentMessage[] {
  const seen = useRef(new Map<number, number>());
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const now = Date.now();
  for (const m of messages) {
    const made = created.get(m.id);
    if (made !== undefined && !seen.current.has(m.id)) seen.current.set(m.id, made);
    if (m.kind === "thinking" && !seen.current.has(m.id)) seen.current.set(m.id, now);
  }
  // The same list object comes back until a held line is released, so effects that watch it stay quiet.
  const held = messages.filter((m) => { const s = seen.current.get(m.id); return s !== undefined && m.kind !== "thinking" && now - s < MIN_THINKING_MS; }).map((m) => m.id).join(",");
  const shown = useMemo(() => holdThinking(messages, seen.current, Date.now()), [messages, held]); // eslint-disable-line react-hooks/exhaustive-deps
  // Redraw when the earliest held line is due.
  const due = Math.min(...messages.map((m) => {
    const since = seen.current.get(m.id);
    return since !== undefined && m.kind !== "thinking" && now - since < MIN_THINKING_MS ? since + MIN_THINKING_MS - now : Infinity;
  }));
  useEffect(() => {
    if (!Number.isFinite(due)) return;
    const t = setTimeout(tick, due + 20);
    return () => clearTimeout(t);
  }, [due]);
  return shown;
}
