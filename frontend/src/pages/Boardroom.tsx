import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAction, useFile, useMessages, useNotes } from "../api/hooks";
import type { AgentKey, AgentMessage, Company, NoteResult } from "../api/types";
import { PageHeader } from "../components/bits";
import { SeatRow, tableCaption } from "../components/boardroom/BoardTable";
import { MinutesBook, type EntryActions } from "../components/boardroom/MinutesBook";
import { NotePad, type PadHandle } from "../components/boardroom/NotePad";
import { OfficeStage } from "../components/boardroom/OfficeStage";
import { Agenda, NotesPanel, PanelTabs, type PanelTab } from "../components/boardroom/SidePanel";
import { deskCounts, initialPad, newKey, speaker, type PadMode } from "../lib/boardroom";
import { markThinking, useThinkingHold } from "../lib/thinking";
import { useUi } from "../lib/ui";

const OFFLINE = "Couldn't send. Check your connection.";

function useWide(query = "(min-width: 900px)") {
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return wide;
}

/** A failure the founder can act on: the server's own words, or a plain offline message. */
const failure = (error: unknown) => (error instanceof Error && "status" in error ? error.message : OFFLINE);

type Confirm = { kind: "question" | "duplicate"; similar?: string } | null;

function Room({ company }: { company: Company }) {
  const { outputs, pending, active, canStart, startLabel, startStage } = useFile();
  const { data, isPending } = useMessages();
  const notes = useNotes();
  const queries = useQueryClient();
  const notify = useUi((s) => s.notify);
  const pause = useAction(api.setPaused);
  const wide = useWide();
  const navigate = useNavigate();
  // A department's "preparing an answer" line stays up for a moment, even when the reply comes at once.
  const messages = useThinkingHold(data ?? []);

  // The pad: Message on every load, the draft kept when the mode changes.
  const [pad, setPad] = useState(initialPad);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [tab, setTab] = useState<PanelTab | "minutes">("minutes");
  const key = useRef<string | null>(null);
  const padRef = useRef<PadHandle>(null);
  const end = useRef<HTMLDivElement>(null);

  const refresh = () => queries.invalidateQueries({ predicate: (q) => ["messages", "notes", "outputs", "company"].includes(String(q.queryKey[0])) });
  const talking = speaker(company, messages);
  const desks = deskCounts(outputs);

  // The message pad is sticky and covers the last few lines, so scroll the page fully down, not just to the end marker.
  const toEnd = () => requestAnimationFrame(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (end.current) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  });

  // Keep the newest entry in view while the founder is reading the bottom of the minutes.
  const count = messages.length + messages.filter((m) => m.kind === "reply").length;
  useEffect(() => {
    const nearBottom = window.innerHeight + window.scrollY > document.body.scrollHeight - 360;
    if (nearBottom) toEnd();
  }, [count]);

  useEffect(() => {
    if (status?.tone !== "ok") return;
    const t = setTimeout(() => setStatus(null), 4000);
    return () => clearTimeout(t);
  }, [status]);

  const setText = (text: string) => { setPad((p) => ({ ...p, text })); key.current = null; setStatus(null); setConfirm(null); };
  const setMode = (mode: PadMode) => { setPad((p) => ({ ...p, mode })); setStatus(null); setConfirm(null); };
  const pick = (agent: AgentKey | null) => setPad((p) => ({ ...p, chip: agent, mode: agent ? "message" : p.mode }));
  const sitDown = (agent: AgentKey) => { pick(agent); if (!wide) setTab("minutes"); padRef.current?.focus(); };
  const chair = () => { setMode("note"); padRef.current?.focus(); };
  const openDocs = () => navigate(pending.length === 1 ? `/documents/${pending[0].id}` : "/approvals");
  const cleared = () => { setPad((p) => ({ ...p, text: "", chip: null })); key.current = null; setConfirm(null); };

  async function sendMessage(text = pad.text) {
    key.current ??= newKey();
    setBusy(true);
    try {
      const sent = await api.sendMessage(company.id, text.trim(), pad.chip ? [pad.chip] : [], key.current);
      // Show your question and the department taking it up straight away, before the minutes reload.
      if (sent.line.kind === "thinking") markThinking(sent.line.id);
      queries.setQueryData<AgentMessage[]>(["messages", company.id], (old = []) => {
        const have = new Set(old.map((m) => m.id));
        return [...old, ...[sent.message, sent.line].filter((m) => !have.has(m.id))];
      });
      cleared();
      setPad((p) => ({ ...p, mode: "message" }));
      setStatus(null);
      toEnd();
      await refresh();
      toEnd();
    } catch (error) {
      setStatus({ tone: "error", text: failure(error) });  // the draft stays in the pad
    } finally {
      setBusy(false);
    }
  }

  async function saveNote(force = false) {
    setBusy(true);
    try {
      const r: NoteResult = await api.addNote(company.id, pad.text.trim(), force);
      if (r.status === "confirm") {
        setConfirm({ kind: r.reason === "question" ? "question" : "duplicate", similar: r.similar?.text });
        return;
      }
      cleared();
      setStatus({ tone: "ok", text: r.replaced ? `Saved. Replaced your earlier note: “${r.replaced.text}”` : r.message });
      await refresh();
    } catch (error) {
      setStatus({ tone: "error", text: failure(error) });
    } finally {
      setBusy(false);
    }
  }

  const actions: EntryActions = {
    onRetry: async (m: AgentMessage) => { await api.retryMessage(company.id, m.id).catch((e) => notify(failure(e))); await refresh(); },
    onSaveNote: async (m, force) => {
      try {
        const r = await api.saveAsNote(company.id, m.id, force);
        await refresh();
        return r.status === "saved" ? "saved" : "duplicate";
      } catch (error) {
        notify(failure(error));
        return "error";
      }
    },
    onExample: (chip, text) => { setPad({ mode: "message", chip, text }); key.current = null; padRef.current?.focus(); },
  };

  const confirmBar: ReactNode = confirm && (
    <div className="pad-confirm" role="alert">
      {confirm.kind === "question" ? (
        <>
          <p>This looks like a question. Send as a message instead?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-small btn-stamp" onClick={() => { setConfirm(null); void sendMessage(); }}>Send as message</button>
            <button type="button" className="btn btn-small" onClick={() => void saveNote(true)}>Save as note</button>
          </div>
        </>
      ) : (
        <>
          <p>You already have a note like this{confirm.similar ? `: “${confirm.similar}”` : "."}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-small btn-primary" onClick={() => void saveNote(true)}>Save anyway</button>
            <button type="button" className="btn btn-small" onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );

  // The runner files a flag ending "could not finish" when a stage stops on an NVIDIA failure.
  const stageLines = messages.filter((m) => ["proposal", "flag", "revision", "question", "note"].includes(m.kind) && m.agent !== "founder");
  const last = stageLines[stageLines.length - 1];
  const stopped = !company.running && canStart && last?.kind === "flag" && last.text.includes("could not finish") ? last : null;

  const headerActions = company.running ? (
    <button className="btn" onClick={() => pause.run(company.id, !company.paused)}>{company.paused ? "Resume the meeting" : "Pause the meeting"}</button>
  ) : (
    <>
      {pending.length > 0 && <Link className="btn" to="/approvals">Review {pending.length} {pending.length === 1 ? "document" : "documents"}</Link>}
      {canStart && !wide && <button className="btn btn-stamp" onClick={startStage}>{startLabel}</button>}
    </>
  );

  const agenda = <Agenda company={company} pending={pending} active={active} canStart={canStart} startLabel={startLabel} onStart={startStage} />;
  const showing = wide ? "minutes" : tab;

  return (
    <div className="boardroom">
      <PageHeader title="Boardroom" actions={headerActions}>You chair the meeting. Ask a department head, or leave a note the whole team will follow.</PageHeader>
      {stopped && (
        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border-l-4 border-stamp bg-sheet p-5 shadow-sm">
          <div className="min-w-0 max-w-[70ch]"><p className="font-semibold text-stamp">The meeting stopped</p><p className="mt-1 font-doc text-17">{stopped.text}</p></div>
          <button className="btn btn-stamp" onClick={startStage}>{startLabel}</button>
        </div>
      )}

      {wide ? (
        <OfficeStage company={company} messages={messages} outputs={outputs} pending={pending} ready={!isPending} desks={desks}
          speaking={talking} onPick={sitDown} onFounder={chair} onDocs={openDocs} />
      ) : (
        <SeatRow founder={company.founder_name} desks={desks} speaking={talking} onPick={sitDown} />
      )}
      <p className={`board-caption ${talking ? "is-live" : ""}`}>{tableCaption(talking, pending.length)}</p>

      <div className="board-columns">
        <div className="min-w-0">
          {!wide && <PanelTabs tab={tab} onTab={setTab} notes={notes?.count ?? 0} extra />}
          {showing === "minutes" && <MinutesBook company={company} messages={messages} outputs={outputs} actions={actions} loading={isPending} />}
          {showing === "agenda" && <div className="side-sheet">{agenda}</div>}
          {showing === "notes" && <div className="side-sheet"><NotesPanel company={company} /></div>}
          <div ref={end} />
          <NotePad ref={padRef} mode={pad.mode} text={pad.text} chip={pad.chip} busy={busy} status={status} confirm={confirmBar}
            onMode={setMode} onText={setText} onChip={pick} onSubmit={() => (pad.mode === "message" ? void sendMessage() : void saveNote())} />
        </div>
        {wide && (
          <aside className="board-side" aria-label="Agenda and notes">
            <PanelTabs tab={tab === "minutes" ? "agenda" : tab} onTab={setTab} notes={notes?.count ?? 0} />
            <div className="side-sheet">{tab === "notes" ? <NotesPanel company={company} /> : agenda}</div>
          </aside>
        )}
      </div>
    </div>
  );
}

/** Switching to another company file starts a fresh room: input, mode and draft all reset. */
export function Boardroom() {
  const { company } = useFile();
  return <Room key={company.id} company={company} />;
}
