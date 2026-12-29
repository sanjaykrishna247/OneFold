import { Link } from "react-router-dom";
import type { Output } from "../api/types";
import { AGENTS } from "../lib/agents";
import { formatDate } from "../lib/format";
import { Seal, stageName } from "./bits";

const STATUS = { pending: ["Needs your decision", "text-stamp"], approved: ["Approved", "text-seal"], rejected: ["Being changed", "text-soft"] } as const;

/** The file's index page: one ruled line per document. */
export function Register({ outputs }: { outputs: Output[] }) {
  return (
    <ul className="sheet px-5 sm:px-8">
      {outputs.map((o) => (
        <li key={o.id} className="border-b border-rule last:border-0">
          <Link to={`/documents/${o.id}`} className="group grid grid-cols-[auto_1fr] items-center gap-x-4 py-5 sm:grid-cols-[auto_1fr_auto]">
            <Seal agent={o.agent} size={36} />
            <span>
              <span className="block text-17 font-semibold group-hover:underline group-hover:underline-offset-4">{o.title}</span>
              <span className="text-soft">{AGENTS[o.agent].name}, {stageName(o.stage)} stage, version {o.version}</span>
            </span>
            <span className={`font-semibold max-sm:col-start-2 max-sm:mt-1 ${STATUS[o.approval][1]}`}>
              {STATUS[o.approval][0]}{o.approved_at && <span className="font-medium text-soft"> {formatDate(o.approved_at)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
