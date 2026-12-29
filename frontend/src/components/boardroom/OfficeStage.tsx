/**
 * The top of the Boardroom: the 3D office, or the flat table (Simple view). The 3D code is a
 * separate bundle, loaded only here; the minutes and the input below work while it loads.
 * Without WebGL, or on a narrow screen, the flat table is shown instead.
 */
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useActiveCall } from "../../api/hooks";
import type { AgentKey, AgentMessage, Company, Output } from "../../api/types";
import { SEATS } from "../../lib/boardroom";
import { onCall, sceneLabel, savedView, thinkingAgents, toolingAgents, useOfficeEvents, VIEW_KEY, webglAvailable, type BoardView } from "../../lib/office";
import { BoardTable } from "./BoardTable";
import type { Who } from "./office/OfficeScene";

const OfficeScene = lazy(() => import("./office/OfficeScene"));

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** If the 3D scene fails (a lost GPU, a driver bug), the flat table takes over. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

interface Props {
  company: Company; messages: AgentMessage[]; outputs: Output[]; pending: Output[]; ready: boolean;
  desks: Map<AgentKey, { filed: number; waiting: number }>; speaking: AgentKey | null;
  onPick: (agent: AgentKey) => void; onFounder: () => void; onDocs: () => void;
}

export function OfficeStage({ company, messages, outputs, pending, ready, desks, speaking, onPick, onFounder, onDocs }: Props) {
  const [webgl] = useState(webglAvailable);
  const [view, setView] = useState<BoardView>(savedView);
  const [resetKey, setResetKey] = useState(0);
  const [focus, setFocus] = useState<Who | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reduced = useReducedMotion();
  const call = onCall(useActiveCall());
  const events = useOfficeEvents(messages, outputs, ready);
  const thinking = thinkingAgents(company, messages);
  const tooling = toolingAgents(messages);
  const office = webgl && view === "office";

  const choose = (v: BoardView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: the choice lasts this visit */ }
  };

  const flat = <BoardTable founder={company.founder_name} company={company.name} desks={desks} speaking={speaking} onPick={onPick} />;
  const label = sceneLabel({ speaking: events.speech?.agent ?? null, thinking, waiting: pending.length, call });

  return (
    <section className="office" aria-label="The meeting room">
      <div className="office-bar">
        {webgl ? (
          <div className="view-switch" role="radiogroup" aria-label="How to show the room">
            {(["office", "simple"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? "is-on" : ""} onClick={() => choose(v)}>
                {v === "office" ? "Office view" : "Simple view"}
              </button>
            ))}
          </div>
        ) : <p className="text-13 text-soft">Simple view. This browser can't show the 3D office.</p>}
        {office && loaded && (
          <div className="flex items-center gap-3">
            <p className="office-hint">Drag to look around. Pinch, or hold Ctrl or ⌘ and scroll, to zoom.</p>
            <button type="button" className="btn btn-small" onClick={() => setResetKey((k) => k + 1)}>Reset view</button>
          </div>
        )}
      </div>

      {office ? (
        <Fallback fallback={flat}>
          <div className="office-frame">
            <div className="office-canvas" role="img" aria-label={label}>
              <Suspense fallback={<OfficeSkeleton />}>
                <OfficeScene company={company} thinking={thinking} tooling={tooling} events={events} waiting={pending}
                  approved={outputs.filter((o) => o.approval === "approved").length} call={call} reduced={reduced}
                  focus={focus} resetKey={resetKey} onPick={onPick} onFounder={onFounder} onDocs={onDocs} onReady={() => setLoaded(true)} />
              </Suspense>
            </div>
            <ul className="office-people" aria-label="People in the room">
              <li><button type="button" onFocus={() => setFocus("founder")} onBlur={() => setFocus(null)} onClick={onFounder}>Leave a note as {company.founder_name || "the chair"}</button></li>
              {SEATS.map((s) => (
                <li key={s.agent}>
                  <button type="button" onFocus={() => setFocus(s.agent)} onBlur={() => setFocus(null)} onClick={() => onPick(s.agent)}>Ask {s.name}</button>
                </li>
              ))}
              {pending.length > 0 && <li><button type="button" onClick={onDocs}>Read and decide ({pending.length} waiting)</button></li>}
            </ul>
          </div>
        </Fallback>
      ) : flat}
    </section>
  );
}

function OfficeSkeleton() {
  return (
    <div className="office-skeleton" role="status">
      <svg viewBox="0 0 600 240" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
        <path d="M120 70 L300 20 L520 70 L520 150 L300 220 L80 150 L80 90 Z" />
        <path d="M300 20 L300 110 M80 90 L300 110 L520 70" />
        <ellipse cx="300" cy="140" rx="120" ry="34" />
      </svg>
      <span>Setting up the office…</span>
    </div>
  );
}
