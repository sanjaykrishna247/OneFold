import { Link } from "react-router-dom";
import type { Output } from "../api/types";
import { AGENTS } from "../lib/agents";
import { formatDate } from "../lib/format";
import { Seal, stageName } from "./bits";

/** The file's register: one ruled line per document, like the index page of an office file. */
export function FileLedger({ outputs, empty, compact = false }: { outputs: Output[]; empty: string; compact?: boolean }) {
  // Compact drops the stage and date columns, for narrow places such as the dashboard.
  const cols = compact ? "md:grid-cols-[minmax(0,1fr)_116px]" : "md:grid-cols-[minmax(0,1fr)_96px_104px_116px]";
  if (!outputs.length) return <p className="sheet px-5 py-6 font-doc text-17 text-soft">{empty}</p>;
  return (
    <div className="sheet overflow-hidden">
      <div className={`hidden gap-4 border-b border-rule bg-wash/50 px-5 py-2.5 text-13 font-semibold text-soft md:grid ${cols}`}>
        <span>Document</span>{!compact && <><span>Stage</span><span>Date</span></>}<span className="text-right">Status</span>
      </div>
      <ul>
        {outputs.map((o) => (
          <li key={o.id} className="border-b border-rule last:border-0">
            <Link to={`/documents/${o.id}`} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-wash/40 ${cols}`}>
              <span className="flex min-w-0 items-center gap-3">
                <Seal agent={o.agent} size={32} />
                <span className="min-w-0"><span className="block truncate font-semibold">{o.title}</span><span className="text-13 text-soft">{AGENTS[o.agent].name}, {compact ? `${stageName(o.stage)}, ${formatDate(o.approved_at ?? o.created_at)}` : `version ${o.version}`}</span></span>
              </span>
              {!compact && <span className="text-soft max-md:hidden">{stageName(o.stage)}</span>}
              {!compact && <span className="text-soft max-md:hidden">{formatDate(o.approved_at ?? o.created_at)}</span>}
              <span className="text-right">
                {o.approval === "approved" ? <span className="mini-stamp">Approved</span> : <span className="rounded-full bg-stamp/10 px-2.5 py-1 text-13 font-semibold text-stamp">Needs you</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
