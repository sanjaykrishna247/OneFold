import type { ReactNode } from "react";
import { useSources } from "../api/hooks";
import type { AgentKey, StageKey } from "../api/types";
import { AGENTS } from "../lib/agents";
import { formatDate } from "../lib/format";
import { Icon, type IconName } from "./Icon";

/** A department's mark: its icon in white on a solid circle of its colour, with a fine outer ring. */
export function Seal({ agent, size = 32 }: { agent: AgentKey; size?: number }) {
  const { color, icon } = AGENTS[agent];
  return (
    <span aria-hidden="true" className="inline-grid shrink-0 place-items-center rounded-full text-sheet"
      style={{ width: size, height: size, background: color,
        boxShadow: `inset 0 -2px 0 rgb(0 0 0 / 0.18), 0 0 0 2px var(--sheet), 0 0 0 3px color-mix(in srgb, ${color} 30%, transparent)` }}>
      <Icon name={icon} size={Math.round(size * 0.52)} stroke={size >= 36 ? 1.8 : 2} />
    </span>
  );
}

/** Link to an official source, with the date someone last checked it. */
export function SourceChip({ id }: { id: string }) {
  const source = useSources()[id.split("#")[0]];
  if (!source) return null;
  return (
    <a href={source.source_url} target="_blank" rel="noreferrer"
      className="inline-flex min-h-7 flex-wrap items-center gap-x-2 rounded-full border border-rule bg-paper px-3 py-0.5 font-ui text-13 font-semibold hover:border-ink">
      {source.title}
      <span className="font-medium text-soft">{source.verified_on ? `Checked ${formatDate(source.verified_on)}` : "Not checked yet"}</span>
    </a>
  );
}

export function Sources({ ids }: { ids?: string[] }) {
  if (!ids?.length) return null;
  return <span className="mt-2 flex flex-wrap gap-2">{[...new Set(ids)].map((id) => <SourceChip key={id} id={id} />)}</span>;
}

export function FileIcon({ width = 44 }: { width?: number }) {
  return (
    <svg width={width} viewBox="0 0 44 36" aria-hidden="true">
      <path d="M2 5a3 3 0 0 1 3-3h11l5 5h18a3 3 0 0 1 3 3v21a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z" fill="var(--stamp)" />
      <path d="M8 11h28v7H8z" fill="var(--sheet)" />
      <path d="M11 14.5h16" stroke="var(--stamp)" strokeWidth="1.5" />
    </svg>
  );
}

const PAGE_ICON: Record<string, [IconName, string]> = {
  Boardroom: ["boardroom", "var(--ink)"], Agents: ["network", "var(--marketing)"], Approvals: ["approvals", "var(--stamp)"],
  Documents: ["documents", "var(--pitch)"], "Pitch kit": ["pitch", "var(--pitch)"], Schemes: ["schemes", "var(--brass)"], Knowledge: ["search", "var(--seal)"],
  "Investor room": ["investor", "#1E6B6B"], "How you answered": ["investor", "#1E6B6B"], Ask: ["ask", "#2F5D8A"], Calls: ["phone", "var(--ink)"],
};

/** An icon in white on a solid circle, in the same style as the department marks. */
export function IconTile({ name, size = 52, color = "var(--ink)" }: { name: IconName; size?: number; color?: string }) {
  return (
    <span aria-hidden="true" className="inline-grid shrink-0 place-items-center rounded-full text-sheet"
      style={{ width: size, height: size, background: color,
        boxShadow: `inset 0 -2px 0 rgb(0 0 0 / 0.18), 0 0 0 2px var(--sheet), 0 0 0 3px color-mix(in srgb, ${color} 30%, transparent)` }}>
      <Icon name={name} size={Math.round(size * 0.48)} stroke={1.9} />
    </span>
  );
}

/** Every page starts the same way: icon, title and one line on the left, the page's actions on the right. */
export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  const icon = PAGE_ICON[title];
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b border-rule pb-6">
      <div className="flex min-w-0 max-w-[72ch] items-center gap-4">
        {icon && <IconTile name={icon[0]} color={icon[1]} />}
        <div className="min-w-0">
          <h1 className="text-27 sm:text-36">{title}</h1>
          {children && <p className="mt-1 text-17 text-soft">{children}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </header>
  );
}

/** An empty page is an invitation: what is missing, and the one thing to do about it. */
export function Empty({ title, children, icon = "documents" }: { title: string; children: ReactNode; icon?: IconName }) {
  return (
    <div className="sheet flex flex-col items-center px-6 py-14 text-center">
      <IconTile name={icon} size={72} />
      <h2 className="mt-6 text-21">{title}</h2>
      <div className="mt-2 max-w-[52ch] font-doc text-17 text-soft [&_.btn]:mt-6">{children}</div>
    </div>
  );
}

export function Loading({ label = "Opening the file" }: { label?: string }) {
  return <p role="status" className="py-10 font-doc text-17 text-soft">{label}…</p>;
}

export const stageName = (key: StageKey) => key[0].toUpperCase() + key.slice(1);
