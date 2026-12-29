import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client";
import { useAction, useCompany, useOutputs } from "../api/hooks";
import { IconTile, Seal, Sources } from "../components/bits";
import { Icon } from "../components/Icon";
import { useAgentChats } from "../lib/agentChats";
import { AGENTS } from "../lib/agents";
import { type Agent, CARD, FLOW_AGENTS, type Flow, applyFit, fitToWidth, hasSavedFlow, layoutTree, loadFlow, makesLoop, NO_FIT, saveFlow, standardFlow, type VerticalFit, verticalFit } from "../lib/flow";
import { useUi } from "../lib/ui";

const ROLE: Record<Agent, string> = {
  ceo: "Plans the stages", strategy: "Canvas and positioning", customer_panel: "Five simulated buyers", compliance: "Registration and filings",
  marketing: "Brand, page and launch", pitch: "Slides and logos", scheme_matcher: "Government schemes", investor_panel: "Hard questions",
};
const ASK: Record<Agent, string[]> = {
  ceo: ["What is the plan for this stage?", "What risks should I watch?"],
  strategy: ["Who is my first customer?", "What should I test first?"],
  customer_panel: ["Would you buy this?", "What would you pay?"],
  compliance: ["Do I need GST registration?", "Which company type should I choose?"],
  marketing: ["Where should I spend first?", "What should my landing page say?"],
  pitch: ["What is my elevator pitch?", "Which slide is weakest?"],
  scheme_matcher: ["Which scheme fits me best?", "What do I need for StartupTN?"],
  investor_panel: ["What will investors ask first?", "What would you fix in my pitch?"],
};

/** Where a link leaves one card and enters the next: bottom to top when the next card is lower, side to side otherwise. */
function linkPath(flow: Flow, from: Agent, to: Agent) {
  const a = flow.pos[from], b = flow.pos[to];
  if (Math.abs(b.y - a.y) > CARD.h / 2) {
    const down = b.y > a.y;
    const [x1, y1, x2, y2] = [a.x + CARD.w / 2, down ? a.y + CARD.h : a.y, b.x + CARD.w / 2, down ? b.y : b.y + CARD.h];
    const c = Math.max(30, Math.abs(y2 - y1) / 2) * (down ? 1 : -1);
    return { d: `M${x1} ${y1} C${x1} ${y1 + c} ${x2} ${y2 - c} ${x2} ${y2}`, mid: [(x1 + x2) / 2, (y1 + y2) / 2] };
  }
  const right = b.x > a.x;
  const [x1, y1, x2, y2] = [right ? a.x + CARD.w : a.x, a.y + CARD.h / 2, right ? b.x : b.x + CARD.w, b.y + CARD.h / 2];
  const c = Math.max(30, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
  return { d: `M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`, mid: [(x1 + x2) / 2, (y1 + y2) / 2] };
}

/** The team as movable cards. Drag a card to move it. Drag from its bottom circle, or drop the card itself, onto another card to send its work there. */
function FlowCanvas({ flow, setFlow, selected, onSelect, width, height }: { flow: Flow; setFlow: (f: Flow) => void; selected: Agent | null; onSelect: (a: Agent) => void; width: number; height: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState<number | null>(null);
  const [drop, setDrop] = useState<Agent | null>(null);
  const [link, setLink] = useState<{ from: Agent; x: number; y: number } | null>(null);
  const notify = useUi((s) => s.notify);
  const linked = new Set(flow.edges.flat());
  const size = { w: Math.max(width, CARD.w + 32), h: Math.max(height, ...FLOW_AGENTS.map((a) => flow.pos[a].y + CARD.h + 40)) };

  const point = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left + box.current!.scrollLeft, y: e.clientY - r.top + box.current!.scrollTop };
  };
  const move = (a: Agent, x: number, y: number) =>
    setFlow({ ...flow, pos: { ...flow.pos, [a]: { x: Math.max(8, Math.min(size.w - CARD.w - 8, x)), y: Math.max(8, Math.min(size.h - CARD.h - 8, y)) } } });
  /** Adds a link from `from` to `to`, unless it exists or would make a loop. `pos` lets a dropped card go back. */
  const connect = (from: Agent, to: Agent, pos = flow.pos) => {
    if (flow.edges.some(([f, t]) => f === from && t === to)) return setFlow({ ...flow, pos });
    if (makesLoop(flow, from, to)) {
      setFlow({ ...flow, pos });
      return notify(`${AGENTS[to].name} already leads back to ${AGENTS[from].name}, so that link would make a loop.`);
    }
    setFlow({ ...flow, pos, edges: [...flow.edges, [from, to]] });
    notify(`${AGENTS[from].name} now hands work to ${AGENTS[to].name}.`);
  };

  /** The card under the pointer, other than the one being dragged. */
  const cardAt = (x: number, y: number, dragged: Agent) =>
    (document.elementsFromPoint(x, y).map((el) => (el as HTMLElement).closest<HTMLElement>("[data-agent]")?.dataset.agent)
      .find((id) => id && id !== dragged) as Agent | undefined) ?? null;

  function startDrag(a: Agent, e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    const start = point(e), origin = flow.pos[a];
    let moved = false;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      const p = point(ev);
      if (Math.abs(p.x - start.x) + Math.abs(p.y - start.y) > 3) moved = true;
      move(a, origin.x + p.x - start.x, origin.y + p.y - start.y);
      setDrop(moved ? cardAt(ev.clientX, ev.clientY, a) : null);
    };
    const onUp = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", onMove);
      setDrop(null);
      if (!moved) return onSelect(a);
      // Dropped on another card: join them with a line, and the card goes back to where it was.
      const target = cardAt(ev.clientX, ev.clientY, a);
      if (target) connect(a, target, { ...flow.pos, [a]: origin });
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp, { once: true });
  }

  function startLink(a: Agent, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    setEdge(null);
    setLink({ from: a, ...point(e) });
    const onMove = (ev: PointerEvent) => {
      setLink({ from: a, ...point(ev) });
      setDrop(cardAt(ev.clientX, ev.clientY, a));
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      setLink(null);
      setDrop(null);
      const target = cardAt(ev.clientX, ev.clientY, a);
      if (target) connect(a, target);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  }

  // "Remove link" disappears when the founder clicks anywhere else, or presses Escape.
  useEffect(() => {
    if (edge === null) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest("[data-edge], [data-remove-link]")) setEdge(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setEdge(null);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc); };
  }, [edge]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (edge !== null && (e.key === "Delete" || e.key === "Backspace")) { setFlow({ ...flow, edges: flow.edges.filter((_, i) => i !== edge) }); setEdge(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edge, flow, setFlow]);

  return (
    <div ref={box} className="flow-canvas h-full" onPointerDown={(e) => e.target === e.currentTarget && setEdge(null)}>
      <div className="relative" style={{ width: size.w, height: size.h }}>
        <svg className="pointer-events-none absolute inset-0 z-[2]" width={size.w} height={size.h} aria-hidden="true">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--ink-soft)" /></marker>
            <marker id="arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--stamp)" /></marker>
          </defs>
          {flow.edges.map(([f, t], i) => {
            const { d } = linkPath(flow, f, t);
            const on = edge === i;
            return (
              <g key={`${f}-${t}`} data-edge className="cursor-pointer" style={{ pointerEvents: "all" }} onPointerDown={(e) => { e.stopPropagation(); setEdge(i); }}>
                <path d={d} fill="none" stroke="transparent" strokeWidth="10" />
                <path d={d} fill="none" stroke={on ? "var(--stamp)" : "var(--ink-soft)"} strokeWidth={on ? 2.5 : 1.8} strokeDasharray={on ? undefined : "6 5"} markerEnd={`url(#${on ? "arrow-on" : "arrow"})`} />
              </g>
            );
          })}
          {link && (() => {
            const from = flow.pos[link.from];
            const [x1, y1] = [from.x + CARD.w / 2, from.y + CARD.h];
            return <path d={`M${x1} ${y1} C${x1} ${y1 + 60} ${link.x} ${link.y - 60} ${link.x} ${link.y}`} stroke="var(--stamp)" strokeWidth="2" strokeDasharray="5 4" fill="none" markerEnd="url(#arrow-on)" />;
          })()}
        </svg>

        {edge !== null && flow.edges[edge] && (() => {
          const [f, t] = flow.edges[edge];
          const [mx, my] = linkPath(flow, f, t).mid;
          return (
            <button data-remove-link className="btn absolute z-[3] min-h-9 -translate-x-1/2 -translate-y-1/2 py-1 text-13" style={{ left: mx, top: my }}
              onClick={() => { setFlow({ ...flow, edges: flow.edges.filter((_, i) => i !== edge) }); setEdge(null); }}>
              <Icon name="close" size={14} />Remove link
            </button>
          );
        })()}

        {FLOW_AGENTS.map((a) => {
          return (
            <div key={a} data-agent={a} role="button" tabIndex={0} aria-pressed={selected === a}
              aria-label={`${AGENTS[a].name}. Drag onto another card to send it work. Arrow keys move the card; Enter opens its chat.`}
              className={`flow-card ${selected === a ? "is-selected" : ""} ${linked.has(a) ? "" : "is-out"} ${drop === a ? "is-drop" : ""}`}
              style={{ left: flow.pos[a].x, top: flow.pos[a].y, width: CARD.w, height: CARD.h }}
              onPointerDown={(e) => startDrag(a, e)}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 40 : 10;
                const p = flow.pos[a];
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(a); }
                if (e.key.startsWith("Arrow")) {
                  e.preventDefault();
                  move(a, p.x + (e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0), p.y + (e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0));
                }
              }}>
              <Seal agent={a} size={38} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{AGENTS[a].name}</span>
                <span className="block truncate text-13 text-soft">{ROLE[a]}</span>
              </span>
              <button type="button" className="flow-handle" aria-label={`Drag from here to join ${AGENTS[a].name} to another agent`} onPointerDown={(e) => startLink(a, e)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A private conversation with one department, plus where it sits in the flow. */
function AgentPanel({ agent, flow, setFlow, onClose }: { agent: Agent; flow: Flow; setFlow: (f: Flow) => void; onClose: () => void }) {
  const company = useCompany();
  const outputs = useOutputs();
  const thread = `${company.id}:${agent}`;
  const { chats, add, clear } = useAgentChats();
  const lines = chats[thread] ?? [];
  const ask = useAction(api.agentChat);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const gets = flow.edges.filter(([, t]) => t === agent).map(([f]) => f);
  const sends = flow.edges.filter(([f]) => f === agent).map(([, t]) => t);
  const addable = FLOW_AGENTS.filter((a) => a !== agent && !sends.includes(a) && !makesLoop(flow, agent, a));
  const docs = outputs.filter((o) => o.agent === agent);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lines.length, ask.busy]);

  async function send(raw: string) {
    const q = raw.trim();
    if (q.length < 2 || ask.busy) return;
    setText("");
    add(thread, { from: "you", text: q, at: new Date().toISOString() });
    try {
      const r = await ask.run(company.id, agent, q);
      add(thread, { from: "agent", text: r.answer, cites: r.cites, at: new Date().toISOString() });
    } catch {
      // The toast explains the failure.
    }
  }

  return (
    <aside className="chat-side" aria-label={`Chat with ${AGENTS[agent].name}`}>
      <div className="border-b border-rule p-5">
        <div className="flex items-center gap-3">
          <Seal agent={agent} size={46} />
          <div className="min-w-0 flex-1"><h2 className="text-21">{AGENTS[agent].name}</h2><p className="text-13 text-soft">{ROLE[agent]}, {docs.length} {docs.length === 1 ? "document" : "documents"} filed</p></div>
          <button className="btn btn-icon" aria-label="Close the chat" onClick={onClose}><Icon name="close" /></button>
        </div>
        <dl className="mt-4 grid gap-2 text-13">
          <div className="flex flex-wrap items-center gap-1.5"><dt className="w-24 font-semibold text-soft">Gets work from</dt>
            {gets.length ? gets.map((a) => <dd key={a} className="chip min-h-7 py-0.5 text-13">{AGENTS[a].name}</dd>) : <dd className="text-soft">Nobody, so it starts the flow</dd>}</div>
          <div className="flex flex-wrap items-center gap-1.5"><dt className="w-24 font-semibold text-soft">Sends work to</dt>
            {sends.map((a) => (
              <dd key={a}><button className="chip min-h-7 py-0.5 text-13" aria-label={`Stop sending work to ${AGENTS[a].name}`}
                onClick={() => setFlow({ ...flow, edges: flow.edges.filter(([f, t]) => !(f === agent && t === a)) })}>{AGENTS[a].name}<Icon name="close" size={12} /></button></dd>
            ))}
            {addable.length > 0 && (
              <dd><select className="chip min-h-7 cursor-pointer py-0.5 text-13" value="" aria-label="Send work to another agent"
                onChange={(e) => e.target.value && setFlow({ ...flow, edges: [...flow.edges, [agent, e.target.value as Agent]] })}>
                <option value="">Add…</option>{addable.map((a) => <option key={a} value={a}>{AGENTS[a].name}</option>)}
              </select></dd>
            )}
          </div>
        </dl>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto bg-paper/50 p-5" aria-live="polite">
        {lines.length === 0 && (
          <div className="py-6 text-center">
            <p className="font-doc text-17 text-soft">Ask {AGENTS[agent].name} anything about its work for {company.name}.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">{ASK[agent].map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>
          </div>
        )}
        {lines.map((l, i) => (
          <div key={i} className={`flex gap-2.5 ${l.from === "you" ? "flex-row-reverse" : ""}`}>
            {l.from === "agent" && <Seal agent={agent} size={30} />}
            <div className={`chat-bubble ${l.from === "you" ? "is-you" : ""}`}>
              <p className={l.from === "agent" ? "font-doc text-17 leading-[1.55]" : ""}>{l.text}</p>
              {l.cites && l.cites.length > 0 && <Sources ids={l.cites} />}
            </div>
          </div>
        ))}
        {ask.busy && <div className="flex gap-2.5"><Seal agent={agent} size={30} /><div className="chat-bubble"><span className="writing text-soft" aria-label="Writing"><i /><i /><i /></span></div></div>}
        <div ref={end} />
      </div>

      <form className="flex items-center gap-2 border-t border-rule p-3" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <label htmlFor="agent-q" className="sr-only">Message {AGENTS[agent].name}</label>
        <input id="agent-q" autoFocus className="field !mt-0 min-w-0 flex-1" placeholder={`Message ${AGENTS[agent].name}`} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-stamp btn-icon" aria-label="Send" disabled={ask.busy || text.trim().length < 2}><Icon name="send" /></button>
        {lines.length > 0 && <button type="button" className="btn btn-icon" aria-label="Clear this chat" title="Clear this chat" onClick={() => clear(thread)}><Icon name="close" /></button>}
      </form>
    </aside>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const CHAT_SPACE = 416; // the chat's width plus its gap
const GLIDE_MS = 280;   // matches the chat's slide in index.css

/** Moves the shown card positions to `target` in one eased glide, or at once when `instant` is set (dragging). */
function useGlide(target: Flow["pos"], instant: React.MutableRefObject<boolean>) {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (instant.current || reducedMotion()) {
      instant.current = false;
      current.current = target;
      setShown(target);
      return;
    }
    const from = current.current, start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / GLIDE_MS), ease = 1 - (1 - t) ** 3;
      const next = {} as Flow["pos"];
      for (const a of FLOW_AGENTS) next[a] = { x: from[a].x + (target[a].x - from[a].x) * ease, y: from[a].y + (target[a].y - from[a].y) * ease };
      current.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, instant]);
  return shown;
}

export function Agents() {
  const company = useCompany();
  const area = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 1000, h: 640, wide: true });
  // `base` is the founder's own arrangement. What the board shows is fitted to its width, so opening
  // the chat never changes the arrangement itself, and closing it brings every card back.
  const [base, setBase] = useState<Flow>(() => loadFlow(company.id));
  const [selected, setSelected] = useState<Agent | null>(null);
  const [open, setOpen] = useState(false);
  const instant = useRef(false);
  // The founder's own changes are saved exactly as shown, so the board never shifts cards they just placed.
  const [vfit, setVfit] = useState<VerticalFit>(NO_FIT);
  const setFlow = (next: Flow) => { instant.current = true; setVfit(NO_FIT); setBase(next); saveFlow(company.id, next); };
  // The board's width once the chat has finished opening or closing; the tree is laid out for that width at once.
  const boardW = Math.max(CARD.w + 32, room.w - (open && room.wide ? CHAT_SPACE : 0));
  const target = useMemo(
    () => (hasSavedFlow(company.id) ? fitToWidth(applyFit(base, vfit), boardW) : { ...base, pos: layoutTree(base.edges, boardW, room.h) }),
    [base, vfit, boardW, room.h, company.id],
  );
  const shownPos = useGlide(target.pos, instant);

  // An arranged tree is spread to the board's height when the page opens and whenever that height
  // changes, not while the founder is dragging. `baseNow` avoids re-fitting on every change to base.
  const baseNow = useRef(base);
  baseNow.current = base;
  useEffect(() => {
    if (!hasSavedFlow(company.id)) return;
    instant.current = true; // fitting to the board is placed at once; only the chat's slide glides
    setVfit(verticalFit(baseNow.current, room.h));
  }, [room.h, company.id]);
  const flow = useMemo(() => ({ ...target, pos: shownPos }), [target, shownPos]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const fit = () => setRoom({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight), wide: window.innerWidth >= 1024 });
    instant.current = true; // the first measurement places the cards at once: nothing glides on load
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The slide starts a frame after the panel is placed. `wantOpen` stops that frame from reopening
  // a chat the founder has already closed again, for example with a quick Escape.
  const wantOpen = useRef(false);
  const openChat = (a: Agent) => {
    wantOpen.current = true;
    setSelected(a);
    requestAnimationFrame(() => wantOpen.current && setOpen(true));
  };
  const closeChat = () => {
    wantOpen.current = false;
    setOpen(false);
  };

  // Once the chat has slid shut, take it off the page. A timer, not the slide's end event, so a quick
  // open-and-close (when the browser never starts the slide) still closes it. Reopening cancels it.
  useEffect(() => {
    if (open || !selected) return;
    const timer = window.setTimeout(() => setSelected(null), reducedMotion() ? 0 : GLIDE_MS + 40);
    return () => window.clearTimeout(timer);
  }, [open, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeChat();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
        <IconTile name="network" size={40} color="var(--marketing)" />
        <h1 className="text-27">Agents</h1>
        <p className="text-soft">Drag cards to move them, drag from a card's bottom circle to another card to join them, and click a card to chat with it.</p>
      </header>
      <div ref={area} className="flex min-w-0" style={{ height: "max(640px, calc(100dvh - 110px))" }}>
        {/* The board takes whatever width the chat leaves it, and its cards glide to fit that width. */}
        <div className="relative min-w-0 flex-1">
          <FlowCanvas flow={flow} setFlow={setFlow} selected={open ? selected : null} onSelect={openChat} width={boardW} height={room.h} />

          <div className="absolute right-3 top-3 flex gap-2">
            <button className="btn min-h-10 bg-sheet/95 py-1.5 backdrop-blur" onClick={() => setFlow({ ...target, pos: layoutTree(target.edges, boardW, room.h) })}>Tidy up</button>
            <button className="btn min-h-10 bg-sheet/95 py-1.5 backdrop-blur" onClick={() => setFlow(standardFlow(boardW, room.h))}>Reset</button>
          </div>
        </div>
        {/* The slot opens from nothing to the chat's width; the panel inside keeps its width, so its text never reflows. */}
        <div className={`chat-slot ${open ? "is-open" : ""}`}>
          {selected && <AgentPanel key={selected} agent={selected} flow={flow} setFlow={setFlow} onClose={closeChat} />}
        </div>
      </div>
      <p className="mt-2 text-13 text-soft">Your tree is saved in this browser. The departments still run in the standard order until the backend reads it.</p>
    </>
  );
}
