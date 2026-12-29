import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAction, useFile } from "../api/hooks";
import type { Output } from "../api/types";
import { PageHeader, Seal, stageName } from "../components/bits";
import { FileLedger } from "../components/FileLedger";
import { Icon } from "../components/Icon";
import { AGENTS } from "../lib/agents";
import { useUi } from "../lib/ui";

/** One document waiting for the founder: what it is, why it matters, and the two ways to decide. */
function Waiting({ output }: { output: Output }) {
  const approve = useAction(api.approve);
  const notify = useUi((s) => s.notify);
  return (
    <li className="sheet relative overflow-hidden p-5 pl-6 sm:p-6 sm:pl-7">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-stamp" />
      <div className="flex flex-wrap items-start gap-4">
        <Seal agent={output.agent} size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-13 text-soft">{AGENTS[output.agent].name}, {stageName(output.stage)} stage, version {output.version}</p>
          <h3 className="mt-0.5 text-21">{output.title}</h3>
          <p className="mt-2 line-clamp-2 max-w-[70ch] font-doc text-17 text-soft">{output.content.why}</p>
          {output.founder_note && <p className="mt-2 text-13 font-semibold text-stamp">You asked: {output.founder_note}</p>}
        </div>
        <div className="flex w-full gap-2 sm:w-auto sm:flex-col">
          <Link className="btn btn-primary flex-1" to={`/documents/${output.id}`}>Read and decide</Link>
          <button className="btn flex-1" disabled={approve.busy} onClick={async () => { await approve.run(output.id); notify(`${output.title} approved.`); }}>
            <Icon name="approvals" size={18} />Approve now
          </button>
        </div>
      </div>
    </li>
  );
}

export function Approvals() {
  const { company, outputs, pending, active, canStart, startLabel, startStage } = useFile();
  const approved = outputs.filter((o) => o.approval === "approved");
  const facts: [string, string, string][] = [
    ["Waiting for you", String(pending.length), pending.length ? "Decide to move the file on" : "Nothing on your desk"],
    ["Approved so far", `${approved.length} of 11`, `${company.stages.filter((s) => s.status === "done").length} of 6 stages done`],
    ["Stage now", active?.label ?? "Complete", active ? active.goal : "Every stage is approved"],
  ];
  return (
    <>
      <PageHeader title="Approvals">The next stage opens when you have approved every document in this one.</PageHeader>

      <dl className="grid gap-4 sm:grid-cols-3">
        {facts.map(([label, value, note]) => (
          <div key={label} className="sheet p-5">
            <dt className="text-13 font-semibold text-soft">{label}</dt>
            <dd className="mt-1 text-27 font-bold tracking-tight">{value}</dd>
            <dd className="mt-0.5 line-clamp-1 text-13 text-soft">{note}</dd>
          </div>
        ))}
      </dl>

      <section className="mt-10">
        <h2 className="pb-3 text-21">Waiting for you</h2>
        {pending.length ? <ul className="grid gap-4">{pending.map((o) => <Waiting key={o.id} output={o} />)}</ul> : (
          <div className="sheet flex flex-wrap items-center gap-5 p-6">
            <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-seal text-sheet"><Icon name="approvals" size={26} stroke={1.8} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-17 font-semibold">Your desk is clear</p>
              <p className="font-doc text-soft">{canStart && active ? `${active.label} is open. Its documents arrive here as your departments finish them.` : active ? "New documents arrive here as your departments file them." : "Every document in the file is approved."}</p>
            </div>
            {canStart ? <button className="btn btn-stamp" onClick={startStage}>{startLabel}</button> : <Link className="btn" to="/boardroom">Open the Boardroom</Link>}
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="pb-3 text-21">Approved</h2>
        <FileLedger outputs={[...approved].sort((a, b) => (b.approved_at ?? "").localeCompare(a.approved_at ?? ""))} empty="Nothing approved yet. Your first approval lands here with its stamp." />
      </section>
    </>
  );
}
