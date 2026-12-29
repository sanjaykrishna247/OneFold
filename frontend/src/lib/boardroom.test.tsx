import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { AgentMessage, Company } from "../api/types";
import { MinutesBook } from "../components/boardroom/MinutesBook";
import { NotePad } from "../components/boardroom/NotePad";
import { canSend, dropMention, initialPad, limitError, mentionQuery, pickable, speaker } from "./boardroom";

const noop = () => undefined;

describe("the Boardroom pad", () => {
  it("opens in Message mode on every load", () => {
    const pad = initialPad();
    expect(pad).toEqual({ mode: "message", text: "", chip: null });
    const html = renderToStaticMarkup(<NotePad {...pad} busy={false} onMode={noop} onText={noop} onChip={noop} onSubmit={noop} />);
    expect(html).toContain('aria-checked="true" tabindex="0">Message<');
    expect(html).toContain(">Send<");
    expect(html).toContain("Ask your team, e.g. @Marketing make the tagline friendlier");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send/);  // nothing typed yet, so nothing can be sent
  });

  it("changes words and limit in Add note mode", () => {
    const html = renderToStaticMarkup(<NotePad mode="note" text="Budget is ₹2 lakh" chip={null} busy={false} onMode={noop} onText={noop} onChip={noop} onSubmit={noop} />);
    expect(html).toContain(">Save note<");
    expect(html).toContain("17 / 300");
  });

  it("blocks empty and over-long drafts with the server's words", () => {
    expect(canSend("   ", "message")).toBe(false);
    expect(limitError("a".repeat(1001), "message")).toBe("Keep it under 1000 characters");
    expect(limitError("a".repeat(301), "note")).toBe("Keep it under 300 characters");
    expect(canSend("வணக்கம் 🚀\nline two", "message")).toBe(true);
  });

  it("opens the picker on @ and drops the typed mention once a chip is chosen", () => {
    expect(mentionQuery("ask @mar", 8)).toEqual({ start: 4, query: "mar" });
    expect(mentionQuery("mail a@b.com", 12)).toBeNull();
    expect(pickable("mar").map((s) => s.agent)).toEqual(["marketing"]);
    expect(dropMention("@mar make it shorter", 0, 4)).toBe("make it shorter");
  });
});

describe("the minutes", () => {
  const company = { id: 1, name: "Ledgerly", sector: "tech", founder_name: "Nila", running: null, paused: false, stages: [] } as unknown as Company;
  const line = (over: Partial<AgentMessage>): AgentMessage =>
    ({ id: 1, stage: "idea", agent: "founder", kind: "message", text: "", output_id: null, meta: {}, created_at: "2026-12-23T05:00:00Z", ...over });
  const actions = { onRetry: async () => undefined, onSaveNote: async () => "saved" as const, onExample: noop };

  it("escapes HTML a founder types", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter><MinutesBook company={company} outputs={[]} loading={false} actions={actions}
        messages={[line({ text: "<script>alert(1)</script><img src=x onerror=alert(2)>" })]} /></MemoryRouter>);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("shows a pinned note with its tag and a grey system line", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter><MinutesBook company={company} outputs={[]} loading={false} actions={actions} messages={[
        line({ id: 2, kind: "note", text: "Budget is ₹2 lakh", meta: { note_id: 4, tag: "constraint" } }),
        line({ id: 3, agent: "system", kind: "system", text: "Saved. Your team will use this from now on." }),
      ]} /></MemoryRouter>);
    expect(html).toContain("Constraint");
    expect(html).toContain('class="mn-system"');
  });

  it("invites a first question when the minutes are blank", () => {
    const html = renderToStaticMarkup(<MemoryRouter><MinutesBook company={company} outputs={[]} loading={false} actions={actions} messages={[]} /></MemoryRouter>);
    expect(html).toContain("The meeting has started.");
    expect(html).toContain("@Compliance do I need GST registration");
  });

  it("gives the floor to whoever is writing a reply", () => {
    const thinking = line({ agent: "marketing", kind: "thinking", meta: { state: "thinking" } });
    expect(speaker(company, [thinking])).toBe("marketing");
    expect(speaker(company, [{ ...thinking, meta: { state: "queued" } }])).toBeNull();
  });
});
