import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { StageKey } from "../api/types";
import { useFile, useSources } from "../api/hooks";
import { Empty, PageHeader } from "../components/bits";
import { DocumentSheet } from "../components/DocumentSheet";
import { Icon } from "../components/Icon";
import { Register } from "../components/Register";
import { download, fileName, toMarkdown } from "../lib/markdown";

export function Documents() {
  const { company, outputs } = useFile();
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<StageKey | null>(null);
  const words = query.trim().toLowerCase();
  const shown = outputs.filter((o) => (!stage || o.stage === stage) && (!words || (o.title + JSON.stringify(o.content)).toLowerCase().includes(words)));
  const stages = company.stages.filter((s) => outputs.some((o) => o.stage === s.key));
  const sources = useSources();

  return (
    <>
      <PageHeader title="Documents" actions={outputs.length > 0 && (
        <button className="btn" onClick={() => download(`${fileName(company.name)}-company-file.md`, outputs.map((o) => toMarkdown(o, sources)).join("\n---\n\n"))}><Icon name="download" />Download all</button>
      )}>Everything in your company file, in the order it was filed.</PageHeader>
      {outputs.length === 0 ? (
        <Empty title="No documents yet"><p>Run the Idea stage to get your first plan.</p><Link className="btn btn-primary font-ui text-15" to="/">Go to the dashboard</Link></Empty>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <label className="relative min-w-60 flex-1">
              <span className="sr-only">Search your documents</span>
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-soft"><Icon name="search" /></span>
              <input type="search" className="field !mt-0 !pl-11" placeholder="Search your documents" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show one stage">
              <button className="chip" aria-pressed={!stage} onClick={() => setStage(null)}>All</button>
              {stages.map((s) => <button key={s.key} className="chip" aria-pressed={stage === s.key} onClick={() => setStage(s.key)}>{s.label}</button>)}
            </div>
          </div>
          {shown.length ? <Register outputs={shown} /> : (
            <Empty title="No document matches" icon="search"><button className="link text-ink" onClick={() => { setQuery(""); setStage(null); }}>Show all documents</button></Empty>
          )}
        </>
      )}
    </>
  );
}

export function DocumentPage() {
  const { id } = useParams();
  const { company, outputs, pending, canStart, startLabel, startStage } = useFile();
  const output = outputs.find((o) => o.id === Number(id));
  if (!output) return <Empty title="This document is not in the file"><Link className="link text-ink" to="/documents">See all documents</Link></Empty>;
  const next = pending[0] ? <Link className="btn btn-stamp" to={`/documents/${pending[0].id}`}>Next: {pending[0].title}</Link>
    : canStart ? <button className="btn btn-stamp" onClick={startStage}>{startLabel}</button>
    : <Link className="btn" to="/documents">See all documents</Link>;
  return <DocumentSheet key={output.id} output={output} founder={company.founder_name} next={next} />;
}
