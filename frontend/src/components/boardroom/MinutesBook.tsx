import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { AgentKey, AgentMessage, Company, Output, SourceLink, ToolUse } from "../../api/types";
import { dayHeading, examples, seatName, TAG_LABEL } from "../../lib/boardroom";
import { formatDate, formatTime, serverDate } from "../../lib/format";
import { Seal, Sources } from "../bits";
import { Icon } from "../Icon";

const RETRY_AFTER_S = 20;

export interface EntryActions {
  onRetry: (m: AgentMessage) => Promise<void>;
  onSaveNote: (m: AgentMessage, force?: boolean) => Promise<"saved" | "duplicate" | "error">;
  onExample: (chip: AgentKey, text: string) => void;
}

const TAG: Partial<Record<string, [string, string]>> = {
  proposal: ["Filed", "tag-proposal"], flag: ["Flag", "tag-flag"], revision: ["Revised", "tag-revision"], question: ["Question", "tag-question"],
  note: ["Note", ""], message: ["Message", ""], reply: ["Reply", "tag-proposal"], failed: ["Not answered", "tag-flag"],
};

/** The old minutes line: who spoke, a small tag for what kind of line it is, and the time. */
function Header({ m, label, aside }: { m: AgentMessage; label?: string | null; aside?: React.ReactNode }) {
  const tag = label === null ? undefined : label ? [label, ""] : TAG[m.kind];
  const name = m.agent === "founder" ? "You" : seatName(m.agent);
  return (
    <p className="mn-head flex flex-wrap items-center gap-x-2.5">
      <strong className="text-17">{name}</strong>
      {tag && <span className={`tag ${tag[1]}`}>{tag[0]}</span>}
      {aside && <span className="text-13 text-soft">{aside}</span>}
      <time dateTime={m.created_at} className="mn-time-head text-13 text-soft" aria-hidden="true">{formatTime(m.created_at)}</time>
    </p>
  );
}

/** The margin of each entry, like an old minutes book: the speaker's seal, with the time written under it. */
function Margin({ m }: { m: AgentMessage }) {
  return (
    <div className="mn-margin">
      <Seal agent={m.agent} size={40} />
      <time dateTime={m.created_at}>{formatTime(m.created_at)}</time>
    </div>
  );
}

function Row({ m, className = "", children }: { m: AgentMessage; className?: string; children: React.ReactNode }) {
  return (
    <li className={`board-entry ${className}`}>
      <Margin m={m} />
      <div className="min-w-0">{children}</div>
    </li>
  );
}

/** A filed document, as a paper tab clipped to the minutes. */
function DocTab({ output, version }: { output: Output; version?: number }) {
  const waiting = output.approval === "pending";
  return (
    <Link to={`/documents/${output.id}`} className="paper-clip">
      <Icon name="documents" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{output.title}</span>
        <span className={`text-13 ${waiting ? "text-stamp" : output.approval === "approved" ? "text-seal" : "text-soft"}`}>
          {version ? `Version ${version}, ` : ""}{waiting ? "waiting for your decision" : output.approval === "approved" ? "approved" : "being changed"}
        </span>
      </span>
      <span className="font-semibold">{waiting ? "Read and decide" : "Open"}</span>
    </Link>
  );
}

function FounderLine({ m, actions }: { m: AgentMessage; actions: EntryActions }) {
  const [state, setState] = useState<"idle" | "busy" | "duplicate" | "saved">(m.meta.saved_note_id ? "saved" : "idle");
  const to = m.meta.mentions?.[0];
  const save = async (force = false) => {
    setState("busy");
    const r = await actions.onSaveNote(m, force);
    setState(r === "saved" ? "saved" : r === "duplicate" ? "duplicate" : "idle");
  };
  return (
    <Row m={m} className="is-you">
      <Header m={m} aside={to && m.kind === "message" ? `to ${seatName(to)}` : null} />
      <p className="mn-text max-w-[68ch] whitespace-pre-line break-words">{m.text}</p>
      {m.meta.offer_note && state !== "saved" && (
        state === "duplicate" ? (
          <p className="mn-offer">You already have a note like this.
            <button className="link" onClick={() => save(true)}>Save anyway</button>
            <button className="link" onClick={() => setState("saved")}>Cancel</button></p>
        ) : (
          <p className="mn-offer">This sounds worth remembering.
            <button className="btn btn-small" disabled={state === "busy"} onClick={() => save()}>Save as note</button></p>
        )
      )}
      {state === "saved" && m.meta.offer_note !== undefined && <p className="mn-offer text-seal">Saved as a note.</p>}
    </Row>
  );
}

function PinnedNote({ m }: { m: AgentMessage }) {
  const tag = m.meta.tag;
  return (
    <Row m={m} className="is-you">
      <Header m={m} label={tag ? TAG_LABEL[tag] : "Note"} aside="note for the team" />
      <div className="slip">
        <svg className="slip-pin" width="18" height="22" viewBox="0 0 18 22" aria-hidden="true">
          <path d="M9 12v9" stroke="var(--rule-strong)" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="9" cy="7" r="6" fill="var(--stamp)" /><circle cx="7" cy="5" r="1.8" fill="var(--sheet)" opacity=".55" />
        </svg>
        <p className="slip-text">{m.text}</p>
      </div>
    </Row>
  );
}

/** After this long, the line says what the wait is: NVIDIA's free tier, not your team. */
const SLOW_AFTER_S = 12;

function Thinking({ m }: { m: AgentMessage }) {
  const queued = m.meta.state === "queued";
  const [, tick] = useState(0);
  useEffect(() => {
    if (queued) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [queued]);
  const waited = Math.round((Date.now() - serverDate(m.created_at).getTime()) / 1000);
  return (
    <li className="board-entry is-live">
      <Margin m={m} />
      <p className="mn-text font-doc text-soft">
        {queued ? m.text : <>{m.meta.tool_label?.replace(/…$/, "") || `${seatName(m.agent)} is preparing an answer`}<span className="writing ml-3" aria-hidden="true"><i /><i /><i /></span></>}
        {!queued && waited >= SLOW_AFTER_S && waited < 600 && (
          <span className="mn-wait ml-3 font-ui text-13">{m.meta.tool ? "Reading sources" : "NVIDIA's free tier is slow"}. Waiting {waited} s; it stops after 2 minutes with a Retry.</span>
        )}
      </p>
    </li>
  );
}

function Failed({ m, onRetry }: { m: AgentMessage; onRetry: EntryActions["onRetry"] }) {
  // A reply that failed while the founder watched retries once by itself after 20 seconds.
  const fresh = Date.now() - serverDate(m.created_at).getTime() < 5 * 60_000;
  const [left, setLeft] = useState(m.meta.retry && fresh ? RETRY_AFTER_S : 0);
  const [busy, setBusy] = useState(false);
  const retry = async () => { setBusy(true); setLeft(0); await onRetry(m).finally(() => setBusy(false)); };
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => (left === 1 ? void retry() : setLeft(left - 1)), 1000);
    return () => clearTimeout(t);
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  const busyText = m.text.startsWith("Your team is busy");
  return (
    <Row m={m} className="is-flag">
      <Header m={m} />
      <p className="mn-text max-w-[68ch] font-doc">{busyText ? `Your team is busy right now.${left ? ` Retrying in ${left} s.` : ""}` : m.text}</p>
      {m.meta.retry && <button className="btn btn-small" disabled={busy} onClick={retry}>Retry</button>}
    </Row>
  );
}

function Reply({ m, output }: { m: AgentMessage; output?: Output }) {
  const aside = m.meta.handoff_from ? `asked by ${seatName(m.meta.handoff_from)}` : m.meta.routed_by ? "asked by the CEO to answer" : null;
  return (
    <Row m={m}>
      <Header m={m} aside={aside} />
      <p className="mn-text max-w-[68ch] whitespace-pre-line break-words font-doc">{m.text}</p>
      {m.meta.cites?.length ? <div className="mn-cites"><Sources ids={m.meta.cites} /></div> : null}
      {m.meta.links?.length ? <Links links={m.meta.links} /> : null}
      {output && <DocTab output={output} version={m.meta.filed_version} />}
      {m.meta.tools?.length ? <ToolLines agent={m.agent} tools={m.meta.tools} /> : null}
      {m.meta.also?.length ? <p className="mn-small">Also mentioned: {m.meta.also.map(seatName).join(", ")}. One department answers each message.</p> : null}
      {m.meta.disclaimer && <p className="mn-small italic">{m.meta.disclaimer}</p>}
    </Row>
  );
}

/** Pages and web results a reply cites. Official pages carry the date they were read; web results say so. */
function Links({ links }: { links: SourceLink[] }) {
  return (
    <div className="mn-cites"><span className="flex flex-wrap gap-2">
      {links.map((l) => (
        <a key={l.id} href={l.url} target={l.kind === "document" ? undefined : "_blank"} rel="noreferrer" className={`source-link is-${l.kind}`}>
          {l.kind === "web" ? "Web source: " : ""}{l.title}
          <span className="text-soft">{l.kind === "page" && l.date ? `Read ${formatDate(l.date)}` : l.kind === "official" ? "Official site" : l.kind === "document" ? "Your file" : "Check it"}</span>
        </a>
      ))}
    </span></div>
  );
}

/** "Used 3 tools", folded: one grey line per tool, such as "Legal read: FSSAI licensing page". */
function ToolLines({ agent, tools }: { agent: AgentKey; tools: ToolUse[] }) {
  const who = seatName(agent);
  return (
    <details className="mn-tools">
      <summary>Used {tools.length} {tools.length === 1 ? "tool" : "tools"}</summary>
      <ul>
        {tools.map((t, i) => <li key={i} className={t.ok ? "" : "is-off"}>{who} {t.label}</li>)}
      </ul>
    </details>
  );
}

function StageLine({ m, output }: { m: AgentMessage; output?: Output }) {
  return (
    <Row m={m} className={m.kind === "flag" ? "is-flag" : ""}>
      <Header m={m} />
      <p className="mn-text max-w-[68ch] font-doc">{m.text}</p>
      {output && <DocTab output={output} />}
    </Row>
  );
}

function Entry({ m, output, actions }: { m: AgentMessage; output?: Output; actions: EntryActions }) {
  if (m.kind === "system") return <li className="board-entry is-system"><span aria-hidden="true" /><p className="mn-system">{m.text} <time dateTime={m.created_at}>{formatTime(m.created_at)}</time></p></li>;
  if (m.agent === "founder" && m.kind === "note" && (m.meta.note_id || m.meta.legacy_note)) return <PinnedNote m={m} />;
  if (m.agent === "founder") return <FounderLine m={m} actions={actions} />;
  if (m.kind === "thinking") return <Thinking m={m} />;
  if (m.kind === "failed") return <Failed m={m} onRetry={actions.onRetry} />;
  if (m.kind === "reply") return <Reply m={m} output={output} />;
  return <StageLine m={m} output={output} />;
}

function Invite({ company, onExample, quiet }: { company: Company; onExample: EntryActions["onExample"]; quiet?: boolean }) {
  return (
    <div className={quiet ? "mn-invite is-quiet" : "mn-invite"}>
      {!quiet && <p className="font-doc text-17">The meeting has started. Ask a department head a question, or leave a note for the team.</p>}
      <p className={quiet ? "text-13 font-semibold text-soft" : "mt-4 text-13 font-semibold text-soft"}>{quiet ? "Ask your team, for example" : "For example"}</p>
      <ul className="mt-1 space-y-1">
        {examples(company).map((e) => (
          <li key={e.text}><button type="button" className="link text-left" onClick={() => onExample(e.chip, e.text)}>@{seatName(e.chip)} {e.text}</button></li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Keeps the writing on the ruled lines: every block in the minutes is rounded up to a whole
 * number of lines (the --line CSS value), so the next entry starts on a line too.
 */
function useSnapToLines(ref: React.RefObject<HTMLElement | null>, deps: unknown[]) {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const line = parseFloat(getComputedStyle(root).getPropertyValue("--line")) || 30;
    const blocks = Array.from(root.querySelectorAll<HTMLElement>(".board-entry, .mn-day, .mn-invite"));
    const snap = (el: HTMLElement) => {
      const extra = parseFloat(el.dataset.snap || "0");
      const natural = el.getBoundingClientRect().height - extra;
      const next = Math.round((Math.ceil(natural / line - 0.02) * line - natural) * 100) / 100;
      if (Math.abs(next - extra) < 0.5) return;
      el.dataset.snap = String(next);
      el.style.paddingBottom = `${next}px`;
    };
    const watch = new ResizeObserver((seen) => seen.forEach((e) => snap(e.target as HTMLElement)));
    blocks.forEach((el) => watch.observe(el));
    return () => watch.disconnect();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The meeting's minutes: a ruled sheet, a margin with the time and the speaker's seal, and a heading per day. */
export function MinutesBook({ company, messages, outputs, actions, loading }: {
  company: Company; messages: AgentMessage[]; outputs: Output[]; actions: EntryActions; loading: boolean;
}) {
  const byId = new Map(outputs.map((o) => [o.id, o]));
  const asked = messages.some((m) => m.agent === "founder" && m.kind === "message");
  const page = useRef<HTMLElement>(null);
  useSnapToLines(page, [messages, outputs, loading]);
  return (
    <section ref={page} className="minutes sheet overflow-hidden" aria-label="Minutes of the meeting">
      {loading ? <p role="status" className="mn-invite font-doc text-17 text-soft">Opening the minutes…</p> : messages.length === 0 ? (
        <Invite company={company} onExample={actions.onExample} />
      ) : (
        <ol aria-live="polite" aria-relevant="additions text">
          {messages.map((m, i) => {
            const day = dayHeading(m.created_at);
            return (
              <li key={m.id} className="contents">
                {day !== (messages[i - 1] && dayHeading(messages[i - 1].created_at)) && <h3 className="mn-day"><span>{day}</span></h3>}
                <ol className="contents"><Entry m={m} output={m.output_id ? byId.get(m.output_id) : undefined} actions={actions} /></ol>
              </li>
            );
          })}
        </ol>
      )}
      {!loading && messages.length > 0 && !asked && <Invite company={company} onExample={actions.onExample} quiet />}
    </section>
  );
}
