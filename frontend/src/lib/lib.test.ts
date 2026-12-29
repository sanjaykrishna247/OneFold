import { describe, expect, it } from "vitest";
import type { Output } from "../api/types";
import { fileName, toMarkdown } from "./markdown";

const doc: Output = {
  id: 1, kind: "calendar", stage: "comply", agent: "compliance", segment: "legal", title: "Yearly compliance calendar", version: 2,
  approval: "pending", founder_note: null, approved_at: null, history: [], done_steps: [], source: "template", created_at: "2026-12-21T00:00:00Z",
  content: {
    why: "Why it matters", how: ["Ask your CA"],
    blocks: [
      { type: "table", head: ["What", "How often"], rows: [["Annual filings", "Yearly | once"]] },
      { type: "steps", items: [{ title: "Register for GST", detail: "Check first", cites: ["gst"] }] },
    ],
  },
};
const sources = { gst: { id: "gst", title: "GST portal", source_url: "https://www.gst.gov.in", verified_on: null } };

describe("markdown export", () => {
  it("keeps tables, steps and sources", () => {
    const md = toMarkdown(doc, sources);
    expect(md).toContain("| What | How often |\n| --- | --- |\n| Annual filings | Yearly \\| once |");
    expect(md).toContain("[GST portal](https://www.gst.gov.in)");
    expect(md).toContain("Version 2. Draft, not approved.");
  });
  it("makes safe file names", () => expect(fileName("Thinai & Co.")).toBe("thinai-co"));
});

import { companyRisk } from "./risk";

describe("risk score", () => {
  const msg = (kind: "flag" | "note", text = "Check the label") => ({ id: 1, stage: "register" as const, agent: "compliance" as const, kind, text, output_id: null, meta: {}, created_at: "" });
  it("adds plain, explainable points", () => {
    const pending = { ...doc, approval: "pending" as const };
    const risk = companyRisk([pending], [msg("flag"), msg("flag", "Strategy could not finish. Busy."), msg("note")]);
    expect(risk.factors.map((f) => f.points)).toEqual([30, 8, 7, 0]);
    expect(risk).toMatchObject({ score: 45, level: "Medium" });
  });
  it("falls as legal work is approved and steps are done", () => {
    const legal = (id: number) => ({ ...doc, id, approval: "approved" as const, done_steps: doc.content.how });
    expect(companyRisk([legal(1), legal(2), legal(3)], [])).toMatchObject({ score: 0, level: "Low" });
  });
});
