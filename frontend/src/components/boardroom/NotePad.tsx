import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { AgentKey } from "../../api/types";
import { canSend, dropMention, LIMIT, limitError, mentionQuery, PAD, pickable, seatName, type PadMode } from "../../lib/boardroom";
import { Seal } from "../bits";
import { Icon } from "../Icon";

export interface PadHandle { focus: () => void }

interface Props {
  mode: PadMode;
  text: string;
  chip: AgentKey | null;
  busy: boolean;
  status?: { tone: "error" | "ok"; text: string } | null;
  confirm?: ReactNode;
  onMode: (m: PadMode) => void;
  onText: (t: string) => void;
  onChip: (a: AgentKey | null) => void;
  onSubmit: () => void;
}

/** The pad lying on the table edge. Message mode asks a department; Add note mode leaves a note for everyone.
 * Typing @ opens the department picker (arrow keys, Enter). Enter sends, Shift+Enter adds a line. */
export const NotePad = forwardRef<PadHandle, Props>(function NotePad(
  { mode, text, chip, busy, status, confirm, onMode, onText, onChip, onSubmit }, ref) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const options = mention && mode === "message" ? pickable(mention.query) : [];
  const open = options.length > 0;
  const tooLong = limitError(text, mode);
  const ready = canSend(text, mode) && !busy;
  const copy = PAD[mode];

  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }));

  useEffect(() => {  // grows with the text, up to six lines
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    if (text) el.style.height = `${Math.min(el.scrollHeight, 168)}px`;  // empty: one line, whatever the placeholder
  }, [text]);

  const choose = (agent: AgentKey) => {
    const el = area.current;
    if (mention && el) onText(dropMention(text, mention.start, el.selectionStart));
    onChip(agent);
    setMention(null);
    requestAnimationFrame(() => el?.focus());
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(options[active].agent); return; }
      if (e.key === "Escape") { e.preventDefault(); setMention(null); return; }
    }
    if (e.key === "Backspace" && chip && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) onChip(null);
    // Typing Tamil or Hindi through an input method uses Enter to pick a word; that Enter must not send.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (ready) onSubmit();
    }
  };

  return (
    <form className={`pad ${mode === "note" ? "is-note" : ""}`} aria-label="Speak to the meeting" onSubmit={(e) => { e.preventDefault(); if (ready) onSubmit(); }}>
      {confirm}
      <div className="composer">
        <div className="composer-text">
          {chip && mode === "message" && (
            <span className="agent-chip">
              <Seal agent={chip} size={20} />{seatName(chip)}
              <button type="button" aria-label={`Remove ${seatName(chip)}`} onClick={() => { onChip(null); area.current?.focus(); }}><Icon name="close" size={14} /></button>
            </span>
          )}
          <label htmlFor="pad-text" className="sr-only">{mode === "message" ? "Message to your team" : "Note for your team"}</label>
          <textarea id="pad-text" ref={area} rows={1} value={text} placeholder={copy.placeholder}
            role="combobox" aria-expanded={open} aria-controls="agent-picker" aria-autocomplete="list"
            aria-activedescendant={open ? `pick-${options[active]?.agent}` : undefined} aria-describedby="pad-hint"
            onChange={(e) => {
              onText(e.target.value);
              setMention(mentionQuery(e.target.value, e.target.selectionStart));
              setActive(0);
            }}
            onKeyDown={onKey} onBlur={() => setTimeout(() => setMention(null), 120)} />
          {open && (
            <ul id="agent-picker" role="listbox" aria-label="Departments" className="picker">
              {options.map((o, i) => (
                <li key={o.agent} id={`pick-${o.agent}`} role="option" aria-selected={i === active}
                  onMouseDown={(e) => { e.preventDefault(); choose(o.agent); }} onMouseEnter={() => setActive(i)}>
                  <Seal agent={o.agent} size={26} />
                  <span className="min-w-0"><span className="block font-semibold">{o.name}</span><span className="block text-13 text-soft">{o.role}</span></span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="composer-bar">
          <div role="radiogroup" aria-label="What to do" className={`mode-pill ${mode === "note" ? "is-note" : ""}`}>
            <span className="mode-thumb" aria-hidden="true" />
            {(["message", "note"] as PadMode[]).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1}
                onClick={() => onMode(m)}
                onKeyDown={(e) => { if (["ArrowLeft", "ArrowRight"].includes(e.key)) { e.preventDefault(); onMode(mode === "message" ? "note" : "message"); } }}>
                {m === "message" ? "Message" : "Add note"}
              </button>
            ))}
          </div>
          <span className={`pad-count ${tooLong ? "text-flag" : ""}`}>{text.trim().length} / {LIMIT[mode]}</span>
          <button className="send-pill" disabled={!ready} aria-busy={busy}>
            {copy.button}<Icon name={mode === "note" ? "plus" : "send"} size={17} stroke={2} />
          </button>
        </div>
      </div>
      <p id="pad-hint" className={`pad-hint ${status?.tone === "error" || tooLong ? "is-error" : status ? "is-ok" : "is-hint"}`} aria-live="polite">
        {tooLong ?? status?.text ?? copy.hint}
      </p>
    </form>
  );
});
