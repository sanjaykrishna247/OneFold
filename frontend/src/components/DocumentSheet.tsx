import { type ReactNode, useRef, useState } from "react";
import { api } from "../api/client";
import { useAction, useCompany, useSources } from "../api/hooks";
import type { Output, OutputContent } from "../api/types";
import { AGENTS } from "../lib/agents";
import { formatDate, formatTime } from "../lib/format";
import { download, fileName, toMarkdown } from "../lib/markdown";
import { useUi } from "../lib/ui";
import { ApprovalStamp } from "./ApprovalStamp";
import { Seal, stageName } from "./bits";
import { Dialog } from "./Dialog";
import { change, DocumentBody, type Editor, HowList, Text } from "./DocumentBody";
import { Icon } from "./Icon";

const TABS = ["Why", "How", "Output"] as const;
type Tab = (typeof TABS)[number];

/** One generated document with its Why, How and Output, and the founder's decisions. `next` shows once it is approved. */
export function DocumentSheet({ output, founder, next }: { output: Output; founder: string; next: ReactNode }) {
  const [tab, setTab] = useState<Tab>("Output");
  const [draft, setDraft] = useState<OutputContent | null>(null);
  const [dialog, setDialog] = useState<"ask" | "versions" | null>(null);
  const [landed, setLanded] = useState(false);
  const [note, setNote] = useState("");
  const tabs = useRef<HTMLDivElement>(null);
  const notify = useUi((s) => s.notify);
  const approve = useAction(api.approve);
  const edit = useAction(api.edit);
  const reject = useAction(api.reject);
  const reopen = useAction(api.reopen);
  const restore = useAction(api.restoreVersion);
  const toggle = useAction(api.toggleStep);
  const sources = useSources();
  const company = useCompany();

  const agent = AGENTS[output.agent].name;
  const content = draft ?? output.content;
  const ticked = content.how.filter((s) => output.done_steps.includes(s)).length;
  const steps = draft ? undefined : { done: output.done_steps, toggle: (step: string) => void toggle.run(output.id, step) };
  const editor: Editor | undefined = draft ? {
    set: (path, value) => setDraft((d) => d && change(d, path, (node, key) => { node[key] = value; })),
    remove: (path) => setDraft((d) => d && change(d, path, (list, i) => { list.splice(i, 1); })),
    add: (path, blank) => setDraft((d) => d && change(d, path, (node, key) => { node[key].push(structuredClone(blank)); })),
  } : undefined;

  function moveTab(e: React.KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const at = (TABS.indexOf(tab) + step + TABS.length) % TABS.length;
    setTab(TABS[at]);
    (tabs.current?.children[at] as HTMLElement).focus();
  }

  const panel = (name: Tab, body: ReactNode) => (
    <div role="tabpanel" id={`panel-${name}`} aria-labelledby={`tab-${name}`} className={tab === name ? "" : "hidden print:block"}>
      <h2 className="print-only mb-2 mt-6 text-21">{name}</h2>{body}
    </div>
  );

  return (
    <article className="print-area">
      <header className="mb-6 flex items-start gap-4">
        <Seal agent={output.agent} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="text-27 sm:text-36">{output.title}</h1>
          <p className="mt-1.5 text-soft">
            {agent} prepared this for the {stageName(output.stage)} stage.{" "}
            {output.history.length ? <button className="link no-print" onClick={() => setDialog("versions")}>Version {output.version}, see earlier ones</button> : "Version 1."}
          </p>
        </div>
        <div className="no-print flex gap-2 max-sm:hidden">
          <button className="btn btn-icon" aria-label="Download as a text file" title="Download as a text file" onClick={() => download(`${fileName(output.title)}.md`, toMarkdown(output, sources))}><Icon name="download" /></button>
          <button className="btn btn-icon" aria-label="Print or save as PDF" title="Print or save as PDF" onClick={() => window.print()}><Icon name="print" /></button>
        </div>
      </header>

      <div ref={tabs} role="tablist" aria-label="Parts of this document" onKeyDown={moveTab} className="tabs max-sm:pl-3">
        {TABS.map((t) => (
          <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)} className="tab">
            {t}{t === "How" && ticked > 0 && <span className="ml-2 text-13 text-seal">{ticked} of {content.how.length}</span>}
          </button>
        ))}
      </div>

      <div className={output.history.length ? "stacked relative" : "relative"}>
        {output.history.length > 0 && <div className="under" aria-hidden="true" />}
        <div className="sheet punched pb-10 pr-5 pt-9 max-sm:pl-12 max-sm:before:left-4 max-sm:after:left-4 sm:pr-10">
          {output.founder_note && <p className="mb-6 border-l-2 border-stamp pl-4 font-doc text-17 text-stamp">You asked: {output.founder_note}</p>}
          {panel("Why", <div className="doc"><p className="!text-21 !leading-[1.55]"><Text path={["why"]} editor={editor}>{content.why}</Text></p></div>)}
          {output.source === "ai" && !draft && <p className="no-print -mt-2 mb-4 text-13 text-soft">Written by the {agent} agent with NVIDIA’s model.</p>}
          {panel("How", <><p className="no-print mb-4 text-soft">{draft ? "Change, add or remove steps." : "Press a number when you have finished that step."}</p><HowList how={content.how} editor={editor} steps={steps} /></>)}
          {panel("Output", <DocumentBody blocks={content.blocks} editor={editor} steps={steps} />)}

          <div className="mt-8 flex min-h-28 flex-wrap items-end justify-between gap-6">
            <p className="max-w-[44ch] text-13 text-soft">
              {output.agent === "compliance" || output.agent === "scheme_matcher"
                ? "Guidance from official sources, not legal advice. Check key steps with a CA or lawyer."
                : output.source === "ai" ? "Written by an AI agent. Check it before you rely on it." : "First draft from a template. Edit anything that does not match your business."}
            </p>
            {output.approved_at && !draft && <ApprovalStamp date={output.approved_at} founder={founder} landing={landed} />}
          </div>
        </div>
      </div>

      <div className="decision" aria-live="polite">
        {draft ? (
          <>
            <button className="btn btn-stamp" disabled={edit.busy} onClick={async () => { await edit.run(output.id, draft); setDraft(null); notify("Saved as a new version."); }}>Save changes</button>
            <button className="btn" onClick={() => setDraft(null)}>Discard changes</button>
            <p className="px-2">Select any highlighted text to change it.</p>
          </>
        ) : output.approval === "pending" ? (
          <>
            <button className="btn btn-stamp sm:px-7" disabled={approve.busy} onClick={() => { setLanded(true); void approve.run(output.id); }}><Icon name="approvals" />Approve</button>
            <button className="btn" onClick={() => setDraft(structuredClone(output.content))}><Icon name="edit" />Edit</button>
            <button className="btn" onClick={() => setDialog("ask")}>Ask for changes</button>
          </>
        ) : output.approval === "approved" ? (
          <>{next}<button className="btn" onClick={async () => { setLanded(false); await reopen.run(output.id); notify("Back on your desk. Approve it again when it is right."); }}>Change this document</button></>
        ) : (
          <p className="flex items-center gap-3 px-2 py-2.5">
            {company.running === output.agent ? `${agent} is rewriting this document with your note` : `${agent} is reading your note`}
            <span className="writing" aria-hidden="true"><i /><i /><i /></span>
          </p>
        )}
      </div>

      <Dialog open={dialog === "ask"} onClose={() => setDialog(null)} title="Ask for changes">
        <form onSubmit={async (e) => { e.preventDefault(); setDialog(null); await reject.run(output.id, note.trim()); setNote(""); }}>
          <label htmlFor="note" className="font-semibold">What should {agent} change?</label>
          <textarea id="note" autoFocus required rows={4} value={note} onChange={(e) => setNote(e.target.value)} className="box mt-2" placeholder="For example: we start with ten customers, not a whole city" />
          <p className="mt-2 text-13 text-soft">With an NVIDIA key, the agent rewrites the document. In template mode your note is pinned here and you make the change with Edit.</p>
          <div className="mt-5 flex gap-3"><button className="btn btn-stamp" disabled={!note.trim()}>Send to {agent}</button><button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button></div>
        </form>
      </Dialog>

      <Dialog open={dialog === "versions"} onClose={() => setDialog(null)} title="Earlier versions">
        <ul>
          {[...output.history].reverse().map((v) => (
            <li key={v.version} className="flex flex-wrap items-center justify-between gap-3 border-t border-rule py-3">
              <div className="min-w-0 flex-1"><p className="font-semibold">Version {v.version}</p><p className="text-soft">Replaced {formatDate(v.saved_at)}, {formatTime(v.saved_at)}</p></div>
              {output.approval === "approved" ? <span className="text-13 text-soft">Press “Change this document” first</span>
                : <button className="btn" onClick={async () => { await restore.run(output.id, v.version); setDraft(null); setDialog(null); notify(`Version ${v.version} is back, saved as a new version.`); }}>Bring back</button>}
            </li>
          ))}
        </ul>
      </Dialog>
    </article>
  );
}
