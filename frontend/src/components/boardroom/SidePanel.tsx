import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useNotes } from "../../api/hooks";
import type { Company, FounderNote, NoteTag, Output, Stage } from "../../api/types";
import { LIMIT, seatName, TAG_LABEL, waitedWords } from "../../lib/boardroom";
import { useUi } from "../../lib/ui";

export type PanelTab = "agenda" | "notes";

interface AgendaProps {
  company: Company;
  pending: Output[];
  active?: Stage;
  canStart: boolean;
  startLabel: string;
  onStart: () => void;
}

function nextStage(company: Company, active?: Stage) {
  if (!active) return null;
  const i = company.stages.findIndex((s) => s.key === active.key);
  return company.stages[i + 1] ?? null;
}

export function Agenda({ company, pending, active, canStart, startLabel, onStart }: AgendaProps) {
  const waiting = [...pending].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const after = nextStage(company, active);
  const stageDocs = active ? pending.filter((o) => o.stage === active.key).length : 0;
  return (
    <div>
      <h2 className="text-21">Today's agenda</h2>
      {waiting.length === 0 ? (
        <p className="mt-2 font-doc text-17 text-soft">Nothing waits for your decision.</p>
      ) : (
        <ol className="agenda-list">
          {waiting.map((o) => (
            <li key={o.id}>
              <p className="font-semibold leading-snug">{o.title}</p>
              <p className="text-13 text-soft">Filed by {seatName(o.agent)}, {waitedWords(o.created_at)}</p>
              <Link to={`/documents/${o.id}`} className="link text-15">Read and decide</Link>
            </li>
          ))}
        </ol>
      )}
      <h2 className="mt-8 border-t border-rule pt-5 text-17">Next on the agenda</h2>
      {!active ? (
        <p className="mt-1 font-doc text-soft">Every stage is approved. The file is complete.</p>
      ) : company.running ? (
        <p className="mt-1 font-doc text-soft">{seatName(company.running)} is working on the {active.label} stage. Your messages wait until it finishes.</p>
      ) : canStart ? (
        <>
          <p className="mt-1 font-doc leading-snug text-soft">{active.label}: {active.goal}.</p>
          <button className="btn btn-primary mt-3 w-full" onClick={onStart}>{startLabel}</button>
        </>
      ) : (
        <p className="mt-1 font-doc leading-snug text-soft">
          {stageDocs ? `Decide the ${stageDocs === 1 ? "document" : `${stageDocs} documents`} above to ` : "Approve this stage's documents to "}
          {after ? `open the ${after.label} stage: ${after.goal.charAt(0).toLowerCase()}${after.goal.slice(1)}.` : "finish the file."}
        </p>
      )}
    </div>
  );
}

function NoteRow({ company, note }: { company: Company; note: FounderNote }) {
  const notify = useUi((s) => s.notify);
  const edit = useAction(api.editNote);
  const remove = useAction(api.deleteNote);
  const [draft, setDraft] = useState<string | null>(null);
  const tooLong = (draft ?? "").trim().length > LIMIT.note;
  return (
    <li className="note-row">
      {draft === null ? (
        <p className="font-doc text-17 leading-snug">{note.text}</p>
      ) : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          if (!draft.trim() || tooLong) return;
          await edit.run(company.id, note.id, { text: draft.trim() }).then(() => setDraft(null)).catch(() => undefined);
        }}>
          <label className="sr-only" htmlFor={`note-${note.id}`}>Edit note</label>
          <textarea id={`note-${note.id}`} className="box min-h-20 text-15" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
          {tooLong && <p className="text-13 text-flag">Keep it under {LIMIT.note} characters</p>}
          <div className="mt-2 flex gap-2">
            <button className="btn btn-small btn-primary" disabled={!draft.trim() || tooLong || edit.busy}>Save</button>
            <button type="button" className="btn btn-small" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="sr-only" htmlFor={`tag-${note.id}`}>Tag</label>
        <select id={`tag-${note.id}`} className="tag-select" value={note.tag ?? ""}
          onChange={(e) => void edit.run(company.id, note.id, { tag: (e.target.value || null) as NoteTag | null }).catch(() => undefined)}>
          <option value="">No tag</option>
          {(Object.keys(TAG_LABEL) as NoteTag[]).map((t) => <option key={t} value={t}>{TAG_LABEL[t]}</option>)}
        </select>
        {draft === null && <button className="link text-13" onClick={() => setDraft(note.text)}>Edit</button>}
        <button className="link text-13" disabled={remove.busy}
          onClick={() => remove.run(company.id, note.id).then(() => notify("Note deleted. Your team will stop using it.")).catch(() => undefined)}>Delete</button>
      </div>
    </li>
  );
}

export function NotesPanel({ company }: { company: Company }) {
  const data = useNotes();
  const notes = data?.notes ?? [];
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-21">Notes for the team</h2>
        <span className="text-13 font-semibold text-soft">{notes.length} of {data?.limit ?? 20} notes</span>
      </div>
      <p className="mt-1 text-13 text-soft">Every department reads these, newest first, before new work. Approved documents stay as they are.</p>
      {notes.length === 0 ? (
        <p className="mt-4 font-doc text-17 text-soft">No notes yet. Switch the pad to Add note and leave one: a budget, a deadline, a decision.</p>
      ) : (
        <ul className="mt-3">{notes.map((n) => <NoteRow key={n.id} company={company} note={n} />)}</ul>
      )}
    </div>
  );
}

export function PanelTabs({ tab, onTab, notes, extra }: { tab: string; onTab: (t: never) => void; notes: number; extra?: boolean }) {
  const tabs: [string, string][] = [...(extra ? [["minutes", "Minutes"] as [string, string]] : []), ["agenda", "Agenda"], ["notes", `Notes (${notes} of 20)`]];
  return (
    <div role="tablist" aria-label="Boardroom panels" className="panel-tabs">
      {tabs.map(([key, label]) => (
        <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => onTab(key as never)}>{label}</button>
      ))}
    </div>
  );
}
