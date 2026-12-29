import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client";
import type { Credit, KnowledgeSource } from "../api/types";
import { Loading, PageHeader } from "../components/bits";
import { formatDate } from "../lib/format";
import { seatName } from "../lib/boardroom";

/** One credit counter: used of cap, as words and a thin bar that turns to the flag colour near the cap. */
function Counter({ title, note, today, month }: { title: string; note: string; today: Credit; month: Credit }) {
  const row = (label: string, c: Credit) => {
    const share = c.cap ? Math.min(1, c.used / c.cap) : 0;
    return (
      <div className="credit-row">
        <span>{label}</span>
        <span className="credit-bar" aria-hidden="true"><i style={{ width: `${share * 100}%` }} className={share >= 0.9 ? "is-near" : ""} /></span>
        <span className="tabular-nums"><strong>{c.used}</strong> of {c.cap}</span>
      </div>
    );
  };
  return (
    <section className="credit">
      <h2 className="text-17">{title}</h2>
      <p className="mt-1 text-13 text-soft">{note}</p>
      <div className="mt-3">{row("Today", today)}{row("This month", month)}</div>
    </section>
  );
}

function SourceRow({ s, staleDays }: { s: KnowledgeSource; staleDays: number }) {
  const scope = [s.agent === "all" ? "Every agent" : seatName(s.agent as never), s.state, s.business_type === "food" ? "Food businesses" : null].filter(Boolean).join(", ");
  return (
    <li className="ks-row">
      <div className="min-w-0">
        <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold hover:underline">{s.title}</a>
        <p className="truncate text-13 text-soft">{s.url.replace(/^https?:\/\//, "")}</p>
      </div>
      <p className="text-13 text-soft">{scope}</p>
      <p className="text-13">{s.passages} {s.passages === 1 ? "passage" : "passages"}</p>
      <p className={`text-13 ${s.stale ? "text-[var(--flag)]" : "text-[var(--seal)]"}`}>
        {s.checked ? `Checked ${formatDate(s.checked)}` : "Never checked"}{s.stale && s.checked ? `, over ${staleDays} days` : ""}
      </p>
    </li>
  );
}

export function Knowledge() {
  const queries = useQueryClient();
  const { data, isPending } = useQuery({ queryKey: ["knowledge"], queryFn: api.knowledge });
  const [note, setNote] = useState<string | null>(null);
  const refresh = useMutation({
    mutationFn: api.refreshKnowledge,
    onSuccess: (r) => { setNote(r.message); void queries.invalidateQueries({ queryKey: ["knowledge"] }); void queries.invalidateQueries({ queryKey: ["sources"] }); },
    onError: (e) => setNote(e instanceof Error ? e.message : "The refresh did not finish. Try again."),
  });
  if (isPending || !data) return <Loading label="Opening the knowledge base" />;
  const { usage } = data;
  const live = data.sources.filter((s) => s.origin === "live");
  const files = data.sources.filter((s) => s.origin !== "live");
  const old = live.filter((s) => s.stale).length;
  return (
    <>
      <PageHeader title="Knowledge">What Legal and the Scheme matcher answer from: saved official pages and the knowledge folder.</PageHeader>

      <div className="credits">
        <Counter title="Official source lookups" today={usage.day} month={usage.month}
          note="All Firecrawl credits, official sites and web search together." />
        <Counter title="Web search" today={usage.web_day} month={usage.web_month}
          note="Its own smaller cap inside the total, so Legal and the Scheme matcher always have credits left." />
      </div>
      {!usage.ready && <p className="mt-3 text-13 text-soft">Live lookups are off: add FIRECRAWL_API_KEY to .env (or leave demo mode). Agents answer from saved sources.</p>}

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-21">Saved from official sites</h2>
          <button type="button" className="btn btn-primary" disabled={refresh.isPending || !usage.ready} onClick={() => refresh.mutate()}>
            {refresh.isPending ? "Refreshing official sources" : "Refresh official sources"}
          </button>
        </div>
        <p className="mt-1 text-13 text-soft">
          Pages older than {data.stale_days} days are read again, within the credit limits. A page read in the last {data.cache_days} days is never paid for twice.
          {old ? ` ${old} ${old === 1 ? "source is" : "sources are"} due.` : ""}
        </p>
        {note && <p role="status" className="mt-2 text-13 font-semibold">{note}</p>}
        {live.length ? <ul className="sheet ks-list mt-4">{live.map((s) => <SourceRow key={s.id} s={s} staleDays={data.stale_days} />)}</ul>
          : <p className="sheet mt-4 p-6 text-soft">No official pages saved yet. Ask Legal a question in the Boardroom, such as “Do I need FSSAI to sell online?”, and the pages it reads are kept here.</p>}
      </section>

      <section className="mt-8">
        <h2 className="text-21">From the knowledge folder</h2>
        <p className="mt-1 text-13 text-soft">Written into knowledge/*.md and checked by a person.</p>
        <ul className="sheet ks-list mt-4">{files.map((s) => <SourceRow key={s.id} s={s} staleDays={data.stale_days} />)}</ul>
      </section>
      <p className="mt-5 text-13 text-soft">Live lookups read only these official sites: {data.domains.join(", ")}.</p>
    </>
  );
}
