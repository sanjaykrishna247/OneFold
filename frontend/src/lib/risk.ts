import type { AgentMessage, Output } from "../api/types";

export interface RiskFactor { label: string; detail: string; points: number; max: number }
export interface Risk { score: number; level: "Low" | "Medium" | "High"; factors: RiskFactor[] }

/**
 * Company risk, 0 to 100. Like the health score it is a plain sum, so every point can be explained:
 * legal work not yet approved, flags raised in the Boardroom, decisions waiting, and approved advice not acted on.
 */
export function companyRisk(outputs: Output[], messages: AgentMessage[]): Risk {
  const legal = outputs.filter((o) => o.segment === "legal" && o.approval === "approved").length;
  const flags = messages.filter((m) => m.kind === "flag" && !m.text.includes("could not finish")).length;
  const waiting = outputs.filter((o) => o.approval !== "approved").length;
  const steps = outputs.filter((o) => o.approval === "approved").flatMap((o) => o.content.how.map((s) => o.done_steps.includes(s)));
  const open = steps.filter((done) => !done).length;
  const factors: RiskFactor[] = [
    { label: "Legal work not approved", detail: `${legal} of 3 legal documents approved`, points: Math.round(30 * (1 - Math.min(legal, 3) / 3)), max: 30 },
    { label: "Flags raised", detail: flags ? `${flags} raised in the Boardroom` : "No flags so far", points: Math.min(25, flags * 8), max: 25 },
    { label: "Decisions waiting", detail: waiting ? `${waiting} ${waiting === 1 ? "document needs" : "documents need"} you` : "Nothing waiting", points: Math.min(20, waiting * 7), max: 20 },
    { label: "Advice not acted on", detail: steps.length ? `${open} of ${steps.length} steps still open` : "No steps yet", points: steps.length ? Math.round((25 * open) / steps.length) : 0, max: 25 },
  ];
  const score = factors.reduce((sum, f) => sum + f.points, 0);
  return { score, level: score < 34 ? "Low" : score < 67 ? "Medium" : "High", factors };
}
