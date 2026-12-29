import { describe, expect, it } from "vitest";
import type { AgentMessage } from "../api/types";
import { holdThinking, MIN_THINKING_MS } from "./thinking";

const reply = { id: 7, company_id: 1, agent: "marketing", kind: "reply", text: "Start with Instagram.", refs_json: {}, meta: {}, created_at: "2026-12-24T08:00:00Z" } as unknown as AgentMessage;

describe("holdThinking", () => {
  it("keeps a fast reply as a preparing line until it has been on screen long enough", () => {
    const seen = new Map([[7, 1000]]);
    expect(holdThinking([reply], seen, 1000 + 200)[0]).toMatchObject({ kind: "thinking", text: "Marketing is preparing an answer…" });
    expect(holdThinking([reply], seen, 1000 + MIN_THINKING_MS)[0]).toBe(reply);
  });
  it("leaves replies it never saw thinking alone", () => {
    expect(holdThinking([reply], new Map(), 0)[0]).toBe(reply);
  });
});
