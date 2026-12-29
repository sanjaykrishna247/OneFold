import type { Block, Output, Source } from "../api/types";
import { formatDate } from "./format";

let SOURCES: Record<string, Source> = {};
const cites = (ids?: string[]) => (ids?.length ? `\n\nSources: ${ids.filter((id) => SOURCES[id]).map((id) => `[${SOURCES[id].title}](${SOURCES[id].source_url})`).join(", ")}` : "");
const cell = (text: string) => text.replace(/\|/g, "\\|");

function block(b: Block): string {
  switch (b.type) {
    case "heading": return `### ${b.text}`;
    case "text": return b.text + cites(b.cites);
    case "list": return b.items.map((i) => `- ${i}`).join("\n");
    case "steps": return b.items.map((s, i) => `${i + 1}. **${s.title}**. ${s.detail}${cites(s.cites).replace("\n\n", "\n   ")}`).join("\n");
    case "canvas": return b.cells.map((c) => `**${c.title}**\n\n${c.items.map((i) => `- ${i}`).join("\n")}`).join("\n\n");
    case "table": return [b.head, b.head.map(() => "---"), ...b.rows].map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n");
  }
}

export function toMarkdown(o: Output, sources: Record<string, Source> = {}): string {
  SOURCES = sources;
  const status = o.approved_at ? `Approved ${formatDate(o.approved_at)}` : "Draft, not approved";
  return [`# ${o.title}`, `Version ${o.version}. ${status}.`, "## Why", o.content.why, "## How", o.content.how.map((s, i) => `${i + 1}. ${s}`).join("\n"), "## Output", ...o.content.blocks.map(block)].join("\n\n") + "\n";
}

export function download(name: string, content: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileName = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "document";
