import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAction, useFile, useMessages } from "../api/hooks";
import type { AgentKey, AgentMessage, Company, Output } from "../api/types";
import { Seal } from "../components/bits";
import { SimulateCall } from "../components/SimulateCall";
import { Tick } from "../components/DocumentBody";
import { FileLedger } from "../components/FileLedger";
import { HealthGauge, RiskGauge } from "../components/Gauges";
import { AGENTS } from "../lib/agents";
import { formatTime, serverDate } from "../lib/format";
import { companyRisk } from "../lib/risk";

function NextPaper() {
  const { company, pending, active, canStart, startLabel, startStage } = useFile();
  const paper = (title: string, text: string, action?: ReactNode) => (
    <>
      <h1 className="text-27 sm:text-36">{title}</h1>
      <p className="mt-3 max-w-[58ch] font-doc text-17">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </>
  );
  if (company.running) {
    return paper(`${AGENTS[company.running].name} ${company.paused ? "is paused" : "is at work"}`, "New documents reach you as soon as they are filed.",
      <Link to="/boardroom" className="btn btn-primary">Watch the Boardroom</Link>);
  }
  if (pending.length) {
    const [next] = pending;
    const more = pending.length - 1;
    return paper(next.title, `${AGENTS[next.agent].name} filed this for your approval. ${more ? `${more} more ${more === 1 ? "document is" : "documents are"} waiting behind it.` : canStart ? "The rest of this stage is still to come." : "It is the last decision in this pile."}`,
      <Link to={`/documents/${next.id}`} className="btn btn-stamp px-7">Read and decide</Link>);
  }
  if (canStart && active) {
    return paper(active.key === "idea" && !active.played ? `${company.name} is open` : `${active.label} is ready`,
      active.key === "idea" && !active.played ? company.welcome_note : active.played ? "This stage stopped part-way. It carries on from where it was." : `${active.goal}. You approve each document at the end.`,
      <button className="btn btn-stamp px-7" onClick={startStage}>{startLabel}</button>);
  }
  if (active) return paper("Your note is with the department", "The document comes back here in a moment.");
  return paper("Your company file is complete", "All six stages are approved. Practise your pitch before you meet a real investor.",
    <Link to="/investor-room" className="btn btn-stamp">Start pitch practice</Link>);
}

/** Open steps from approved documents, so advice turns into a to-do list. */
function ToDo() {
  const { outputs } = useFile();
  const toggle = useAction(api.toggleStep);
  const all = outputs.filter((o) => o.approval === "approved").flatMap((o) => o.content.how.map((step) => ({ step, o, done: o.done_steps.includes(step) })));
  const open = all.filter((s) => !s.done);
  return (
    <section className="sheet h-full p-6">
      <div className="flex items-baseline justify-between">
        <h2 className="text-21">Things for you to do</h2>
        {all.length > 0 && <p className="text-13 font-semibold text-soft">{all.length - open.length} of {all.length} done</p>}
      </div>
      {all.length > 0 && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-wash" aria-hidden="true"><div className="h-full rounded-full bg-seal" style={{ width: `${((all.length - open.length) / all.length) * 100}%` }} /></div>}
      {open.length === 0 && <p className="py-5 font-doc text-17 text-soft">{all.length ? "All done. Approve the next document to get more steps." : "Steps from each document you approve appear here."}</p>}
      <ol className="mt-2">
        {open.slice(0, 3).map(({ step, o }, i) => (
          <li key={o.id + step} className="todo-row flex items-start gap-3.5 border-b border-rule py-3 last:border-0">
            <Tick n={i + 1} step={step} steps={{ done: [], toggle: () => void toggle.run(o.id, step) }} />
            <div className="min-w-0 pt-0.5"><p className="leading-snug">{step}</p><Link to={`/documents/${o.id}`} className="text-13 text-soft hover:underline hover:underline-offset-3">{o.title}</Link></div>
          </li>
        ))}
      </ol>
      {open.length > 3 && <Link to="/documents" className="link mt-2 inline-block text-13">{open.length - 3} more steps in your documents</Link>}
    </section>
  );
}

const TEAM: { agent: AgentKey; role: string }[] = [
  { agent: "ceo", role: "Plans the stages" },
  { agent: "strategy", role: "Canvas and positioning" },
  { agent: "customer_panel", role: "Five simulated buyers" },
  { agent: "compliance", role: "Registration and filings" },
  { agent: "marketing", role: "Brand, page and launch" },
  { agent: "pitch", role: "Slides and logos" },
  { agent: "scheme_matcher", role: "Government schemes" },
  { agent: "investor_panel", role: "Hard questions" },
];

function greeting(name: string) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return `${hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, ${name.split(" ")[0]}`;
}

/** The departments of the one-founder company, with what each is doing and its last word. */
function Team({ company, outputs, messages }: { company: Company; outputs: Output[]; messages: AgentMessage[] }) {
  const status = (agent: AgentKey) => {
    if (company.running === agent) return { text: company.paused ? "Paused" : "Working now", tone: "text-stamp" };
    const mine = outputs.filter((o) => o.agent === agent);
    if (mine.some((o) => o.approval !== "approved")) return { text: "Waiting for you", tone: "text-stamp" };
    if (mine.length) return { text: `${mine.length} approved`, tone: "text-seal" };
    return messages.some((m) => m.agent === agent) ? { text: "In the meetings", tone: "text-soft" } : { text: "Not started", tone: "text-soft" };
  };
  return (
    <section className="sheet p-6">
      <div className="flex items-baseline justify-between border-b border-ink pb-3">
        <h2 className="text-21">Your team</h2>
        <Link to="/boardroom" className="link">Open the Boardroom</Link>
      </div>
      <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
        {TEAM.map(({ agent, role }) => {
          const said = [...messages].reverse().find((m) => m.agent === agent);
          const { text, tone } = status(agent);
          const working = company.running === agent && !company.paused;
          return (
            <li key={agent} className="flex gap-3 border-b border-rule py-3.5">
              <span className={`relative h-fit rounded-full ${working ? "ring-2 ring-stamp ring-offset-2 ring-offset-sheet" : ""}`}><Seal agent={agent} size={42} /></span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="font-semibold">{AGENTS[agent].name}</span><span className={`text-13 font-semibold ${tone}`}>{text}</span></p>
                <p className="text-13 text-soft">{role}</p>
                {said && <p className="mt-1 line-clamp-2 font-doc leading-snug">{said.text}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The latest papers in the file, as lines of its register. */
function RecentlyFiled({ outputs }: { outputs: Output[] }) {
  return (
    <section>
      <div className="flex items-baseline justify-between pb-3">
        <h2 className="text-21">Recently filed</h2>
        <Link to="/documents" className="link">All documents</Link>
      </div>
      <FileLedger outputs={[...outputs].reverse().slice(0, 5)} empty="Nothing filed yet. Your first plan arrives in the Idea stage." compact />
    </section>
  );
}

/** The documents waiting for the founder, and how many health points each would add when approved. */
function RaiseNext({ company, outputs }: { company: Company; outputs: Output[] }) {
  const waiting = outputs.filter((o) => o.approval !== "approved").slice(0, 3);
  const points = (o: Output) => {
    const seg = company.health.segments.find((s) => s.key === o.segment);
    return seg ? Math.round(25 / seg.required) : 0;
  };
  return (
    <div className="mt-auto pt-6"><div className="border-t border-rule pt-4">
      <h3 className="text-15 font-semibold">Raise it next</h3>
      {waiting.length === 0 ? (
        <p className="mt-2 flex items-center gap-3 rounded-lg bg-seal/10 px-3 py-2.5 font-semibold text-seal">
          <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-seal text-sheet"><svg width="11" height="9" viewBox="0 0 12 10"><path d="m1 5 3.5 3.5L11 1" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg></span>
          {company.health.overall === 100 ? "Every document is approved" : "Start the next stage to get more documents"}
        </p>
      ) : (
        <ul className="mt-2 grid grid-cols-1 gap-2">
          {waiting.map((o) => (
            <li key={o.id} className="min-w-0">
              <Link to={`/documents/${o.id}`} className="flex items-center gap-3 rounded-md border border-rule px-3 py-2 hover:border-ink">
                <Seal agent={o.agent} size={28} />
                <span className="min-w-0 flex-1 truncate font-semibold">Approve {o.title.charAt(0).toLowerCase() + o.title.slice(1)}</span>
                <span className="shrink-0 rounded-full bg-seal/10 px-2 py-0.5 text-13 font-semibold text-seal">+{points(o)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div></div>
  );
}

/** The single biggest risk and the one action that lowers it, at the foot of the risk card. */
const LOWER: Record<string, { action: string; to: string; agent: AgentKey }> = {
  "Legal work not approved": { action: "Approve your legal documents", to: "/approvals", agent: "compliance" },
  "Flags raised": { action: "Read the flags in the Boardroom", to: "/boardroom", agent: "ceo" },
  "Decisions waiting": { action: "Decide on the papers waiting for you", to: "/approvals", agent: "ceo" },
  "Advice not acted on": { action: "Tick off steps you have done", to: "/documents", agent: "strategy" },
};

function LowerNext({ outputs, messages }: { outputs: Output[]; messages: AgentMessage[] }) {
  const top = [...companyRisk(outputs, messages).factors].sort((a, b) => b.points - a.points)[0];
  const next = top && top.points > 0 ? LOWER[top.label] : undefined;
  return (
    <div className="mt-auto pt-6"><div className="border-t border-rule pt-4">
      <h3 className="text-15 font-semibold">Lower it next</h3>
      {!next ? (
        <p className="mt-2 flex items-center gap-3 rounded-lg bg-seal/10 px-3 py-2.5 font-semibold text-seal">
          <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-seal text-sheet"><svg width="11" height="9" viewBox="0 0 12 10"><path d="m1 5 3.5 3.5L11 1" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg></span>
          Nothing is adding risk
        </p>
      ) : (
        <Link to={next.to} className="mt-2 flex min-w-0 items-center gap-3 rounded-md border border-rule px-3 py-2 hover:border-ink">
          <Seal agent={next.agent} size={28} />
          <span className="min-w-0 flex-1 truncate font-semibold">{next.action}</span>
          <span className="shrink-0 rounded-full bg-flag/10 px-2 py-0.5 text-13 font-semibold text-flag">−{top.points}</span>
        </Link>
      )}
    </div></div>
  );
}

/** The six stages as one connected timeline: done, now, or still to come. */
function Journey({ company, outputs }: { company: Company; outputs: Output[] }) {
  return (
    <section className="sheet px-5 py-6 sm:px-8">
      <h2 className="text-21">The journey</h2>
      <ol className="journey mt-6">
        {company.stages.map((s, i) => {
          const docs = outputs.filter((o) => o.stage === s.key);
          const approved = docs.filter((o) => o.approval === "approved").length;
          return (
            <li key={s.key} className={`journey-step ${s.status}`}>
              <span className="journey-node" aria-hidden="true">
                {s.status === "done"
                  ? <svg width="14" height="12" viewBox="0 0 14 12"><path d="m1.5 6 3.5 3.5L12.5 2" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>
                  : i + 1}
              </span>
              <div className="min-w-0">
                <p className="font-semibold">{s.label}<span className="sr-only">, {s.status === "done" ? "approved" : s.status === "active" ? "current stage" : "locked"}</span></p>
                <p className="mt-0.5 text-13 leading-snug text-soft">{s.goal}</p>
                <p className={`mt-1.5 text-13 font-semibold ${s.status === "done" ? "text-seal" : s.status === "active" ? "text-stamp" : "text-soft"}`}>
                  {s.status === "locked" ? "Locked" : docs.length ? `${approved} of ${docs.length} approved` : "Not started"}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The current stage's agenda at the foot of the desk paper: what is done and what is still to come. */
function StageAgenda({ company }: { company: Company }) {
  const stage = company.stages.find((s) => s.status === "active");
  if (!stage) return null;
  return (
    <div className="mt-8 border-t border-rule pt-5">
      <p className="flex items-baseline justify-between gap-3 text-13"><span className="font-semibold">{stage.label} stage</span><span className="text-soft">{stage.played} of {stage.total} done</span></p>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {stage.agenda.map((item, i) => {
          const now = company.running && i === stage.played;
          return (
            <li key={i} className="flex min-w-0 items-center gap-2.5">
              <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${item.done ? "border-seal bg-seal text-sheet" : now ? "border-stamp" : "border-[var(--rule-strong)]"}`}>
                {item.done && <svg width="10" height="8" viewBox="0 0 12 10"><path d="m1 5 3.5 3.5L11 1" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>}
              </span>
              <span className="min-w-0 truncate"><span className="font-semibold">{AGENTS[item.agent].name}</span><span className="text-soft">: {item.title}</span></span>
              <span className="sr-only">{item.done ? ", done" : now ? ", happening now" : ", to come"}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The latest entries from the Boardroom, so the founder sees what the departments are doing. */
function Activity({ messages, running }: { messages: AgentMessage[]; running: AgentKey | null }) {
  const recent = [...messages].reverse().slice(0, 5);
  return (
    <section className="sheet flex h-full flex-col p-6">
      <div className="flex items-baseline justify-between border-b border-ink pb-3">
        <h2 className="text-21">In the Boardroom</h2>
        <Link to="/boardroom" className="link">Open</Link>
      </div>
      {running && <p className="mt-3 flex items-center gap-2 rounded-md bg-stamp/10 px-3 py-2 text-13 font-semibold text-stamp"><span className="writing"><i /><i /><i /></span>{AGENTS[running].name} is writing</p>}
      {recent.length === 0 ? <p className="py-5 font-doc text-17 text-soft">Nothing recorded yet. Start the Idea stage to hear from your departments.</p> : (
        <ol className="mt-1 flex-1">
          {recent.map((m) => (
            <li key={m.id} className="flex gap-3 border-b border-rule py-3 last:border-0">
              <Seal agent={m.agent} size={32} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{m.agent === "founder" ? "You" : AGENTS[m.agent].name}{m.kind === "flag" && <span className="text-flag"> flagged</span>}</span>
                  <time className="shrink-0 text-13 text-soft" dateTime={m.created_at}>{formatTime(m.created_at)}</time>
                </p>
                <p className="line-clamp-2 font-doc leading-snug">{m.text}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Dashboard() {
  const { company, outputs, pending } = useFile();
  // The conversation's working lines (replies being written, grey system lines) are not team activity.
  const messages = (useMessages().data ?? []).filter((m) => !["thinking", "failed", "system"].includes(m.kind));
  const day = Math.max(1, Math.ceil((Date.now() - serverDate(company.created_at).getTime()) / 86_400_000));
  return (
    <div className="grid grid-cols-1 gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-17 text-soft">{greeting(company.founder_name)}</p>
          <h1 className="mt-1 text-36 sm:text-48">{company.name}</h1>
          <p className="mt-1 max-w-[80ch] font-doc text-17 text-soft">{company.idea}. {company.city}, day {day} of the company.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <SimulateCall />
          <Link to="/agents" className="btn">Your team</Link>
          <Link to="/approvals" className="btn btn-stamp">{pending.length ? `Approvals (${pending.length})` : "Approvals"}</Link>
        </div>
      </header>

      <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: the open file, with the two gauges under it. Right: the Boardroom and the founder's to-do list.
            Both columns hold enough to stay level whether the file is short (complete) or long (a paper waiting). */}
        <div className="grid min-w-0 grid-cols-1 gap-6 xl:col-span-8 xl:grid-rows-[auto_1fr]">
          <section className="cover flex p-3 pl-9 sm:p-5 sm:pl-14" aria-label="On your desk">
            <div className="sheet flex w-full flex-col p-6 text-ink sm:p-10">
              <div><NextPaper /></div>
              <StageAgenda company={company} />
            </div>
          </section>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section className="sheet flex flex-col p-6">
              <div className="mb-2 flex items-baseline justify-between gap-3"><h2 className="text-21">Company health</h2><span className="text-13 text-soft">Goes up as you approve</span></div>
              <HealthGauge health={company.health} />
              <RaiseNext company={company} outputs={outputs} />
            </section>
            <section className="sheet flex flex-col p-6">
              <div className="mb-2 flex items-baseline justify-between gap-3"><h2 className="text-21">Risk</h2><span className="text-13 text-soft">Goes down as you act</span></div>
              <RiskGauge risk={companyRisk(outputs, messages)} />
              <LowerNext outputs={outputs} messages={messages} />
            </section>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6 xl:col-span-4 xl:grid-rows-[auto_1fr]">
          <Activity messages={messages} running={company.running} />
          <ToDo />
        </div>

        <div className="xl:col-span-12"><Journey company={company} outputs={outputs} /></div>

        <div className="xl:col-span-7"><Team company={company} outputs={outputs} messages={messages} /></div>
        <div className="xl:col-span-5"><RecentlyFiled outputs={outputs} /></div>
      </div>
    </div>
  );
}
