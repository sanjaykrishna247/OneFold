import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentMessage, Company, Output } from "../api/types";
import { addressee, firstWords, relayWords, toolingAgents, hasSeat, sceneLabel, skyFor, speechSeconds, thinkingAgents, useOfficeEvents, type OfficeEvents } from "./office";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let id = 0;
const msg = (over: Partial<AgentMessage>): AgentMessage =>
  ({ id: ++id, agent: "marketing", kind: "reply", text: "Hello", meta: {}, created_at: new Date().toISOString(), ...over }) as AgentMessage;
const out = (oid: number, approval: Output["approval"]) => ({ id: oid, agent: "compliance", approval }) as Output;
const company = (over: Partial<Company> = {}) => ({ running: null, paused: false, ...over }) as Company;

describe("what the office shows", () => {
  it("keeps a speech bubble to the first twelve words", () => {
    const long = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen";
    expect(firstWords(long)).toBe("one two three four five six seven eight nine ten eleven twelve…");
    expect(firstWords("  short   reply ")).toBe("short reply");
    expect(speechSeconds("hi")).toBe(4);
    expect(speechSeconds(long)).toBeLessThanOrEqual(9);
  });

  it("knows who is thinking: the department running a stage and any writing a reply", () => {
    const writing = msg({ agent: "compliance", kind: "thinking", meta: { state: "thinking" } });
    const queued = msg({ agent: "pitch", kind: "thinking", meta: { state: "queued" } });
    expect(thinkingAgents(company({ running: "strategy" }), [writing, queued]).sort()).toEqual(["compliance", "strategy"]);
    expect(thinkingAgents(company({ running: "strategy", paused: true }), [])).toEqual([]);
  });

  it("follows the founder's clock in the window", () => {
    expect([7, 12, 18, 23, 3].map(skyFor)).toEqual(["morning", "day", "evening", "night", "night"]);
  });

  it("gives Schemes no desk yet", () => {
    expect(hasSeat("marketing")).toBe(true);
    expect(hasSeat("scheme_matcher")).toBe(false);
  });

  it("describes the scene for screen readers", () => {
    expect(sceneLabel({ speaking: "marketing", thinking: [], waiting: 2, call: false }))
      .toBe("The boardroom, seen from your chair at the head of the table. Marketing is speaking. 2 documents wait for your decision.");
    expect(sceneLabel({ speaking: null, thinking: ["compliance"], waiting: 0, call: true }))
      .toBe("The boardroom, seen from your chair at the head of the table. Compliance is preparing an answer. The CEO is on a call with you. Nothing waits for your decision.");
  });
});

describe("tools in the room", () => {
  it("knows who is running a tool, so they look at their laptop", () => {
    const busy = msg({ agent: "compliance", kind: "thinking", meta: { state: "thinking", tool: "fetch_official_page" } });
    const quiet = msg({ agent: "marketing", kind: "thinking", meta: { state: "thinking" } });
    expect(toolingAgents([busy, quiet, msg({ kind: "reply" })])).toEqual(["compliance"]);
  });
});

describe("who a line is said to", () => {
  it("puts your question to the other department in spoken words", () => {
    expect(relayWords("Marketing", "@CEO ask marketing to make the tagline short", "")).toBe("Marketing, can you make the tagline short?");
    expect(relayWords("Compliance", "@Marketing ask @Legal if we need FSSAI first", "")).toBe("Compliance, can you tell us if we need FSSAI first?");
    expect(relayWords("Strategy", "@Pitch tell strategy: the deck needs a market size", "")).toBe("Strategy, over to you: the deck needs a market size");
  });
  it("answers you with a reply, and turns to a colleague it names first", () => {
    expect(addressee(msg({ kind: "reply", text: "Strategy says start small" }))).toBe("founder");
    expect(addressee(msg({ agent: "compliance", kind: "flag", text: "Marketing, please hold the organic claim." }))).toBe("marketing");
    expect(addressee(msg({ agent: "compliance", kind: "note", text: "Registration checklist is ready." }))).toBe("founder");
    expect(addressee(msg({ agent: "strategy", kind: "note", text: "Strategy here. The canvas is done." }))).toBe("founder");
  });
});

describe("moments in the office", () => {
  let root: ReturnType<typeof createRoot> | null = null;
  afterEach(() => { act(() => root?.unmount()); root = null; });

  /** Renders the hook and returns a way to change its inputs and read its latest events. */
  function watch(messages: AgentMessage[], outputs: Output[]) {
    let events: OfficeEvents | null = null;
    function Probe({ m, o }: { m: AgentMessage[]; o: Output[] }) { events = useOfficeEvents(m, o, true); return null; }
    root = createRoot(document.createElement("div"));
    act(() => root!.render(<Probe m={messages} o={outputs} />));
    return {
      update: (m: AgentMessage[], o: Output[]) => act(() => root!.render(<Probe m={m} o={o} />)),
      get: () => events!,
    };
  }

  it("keeps the history quiet on first load", () => {
    const w = watch([msg({ text: "An old reply" })], [out(1, "pending")]);
    expect(w.get().speech).toBeNull();
    expect(w.get().approvals).toEqual([]);
  });

  it("makes a department speak when its reply arrives, even when written into a placeholder", () => {
    const placeholder = msg({ agent: "marketing", kind: "thinking", meta: { state: "thinking" } });
    const w = watch([], []);
    w.update([placeholder], []);
    expect(w.get().speech).toBeNull();
    w.update([{ ...placeholder, kind: "reply", text: "Try three short taglines that name the millet" }], []);
    expect(w.get().speech).toMatchObject({ agent: "marketing", to: "founder", words: "Try three short taglines that name the millet", flag: false });
  });

  it("marks a warning from Compliance, so the room can look concerned", () => {
    const w = watch([], []);
    w.update([msg({ id: 9, agent: "compliance", kind: "flag", text: "GST registration is due before your first sale", output_id: 4 })], []);
    expect(w.get().speech).toMatchObject({ agent: "compliance", flag: true, output: 4 });
  });

  it("leans the founder in on a message, and the department named looks up", () => {
    const w = watch([], []);
    w.update([msg({ agent: "founder", kind: "message", meta: { mentions: ["compliance"] } })], []);
    expect(w.get().lean?.agent).toBe("compliance");
  });

  it("has one department put your question to another, then that one answers you", () => {
    const w = watch([], []);
    const ask = msg({ id: 30, agent: "founder", kind: "message", text: "@Marketing ask legal whether we can say organic",
      meta: { agent: "compliance", handoff_from: "marketing", route_text: "we can say organic", mentions: ["compliance"] } });
    const line = msg({ id: 31, agent: "compliance", kind: "thinking", meta: { state: "thinking", reply_to: 30 } });
    w.update([ask, line], []);
    expect(w.get().speech).toMatchObject({ agent: "marketing", to: "compliance", relay: true, words: "Compliance, can you tell us whether we can say organic?" });
    expect(w.get().lean?.agent).toBe("compliance");
    // The answer comes while Marketing is still asking: it waits its turn instead of talking over.
    w.update([ask, { ...line, kind: "reply", text: "Only with an organic certificate" }], []);
    expect(w.get().speech).toMatchObject({ agent: "marketing", relay: true });
  });

  it("pins a saved note to the whiteboard", () => {
    const w = watch([], []);
    w.update([msg({ agent: "founder", kind: "note", text: "Our first market is Coimbatore", meta: { note_id: 4 } })], []);
    expect(w.get().sticky?.text).toBe("Our first market is Coimbatore");
  });

  it("stamps a document approved while the founder watches", () => {
    const w = watch([], [out(7, "pending"), out(8, "pending")]);
    w.update([], [out(7, "approved"), out(8, "pending")]);
    expect(w.get().approvals.map((a) => a.id)).toEqual([7]);
  });
});
