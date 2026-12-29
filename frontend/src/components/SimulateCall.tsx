import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useAction, useActiveCall, useCallSettings, useCompany } from "../api/hooks";
import type { CallProvider } from "../api/types";
import { useUi } from "../lib/ui";
import { Icon } from "./Icon";

/** "Simulate call": runs the whole call flow now, skipping the wait. Real phone calls explain what is missing. */
export function SimulateCall({ primary = false }: { primary?: boolean }) {
  const company = useCompany();
  const prefs = useCallSettings();
  const active = useActiveCall();
  const notify = useUi((s) => s.notify);
  const start = useAction(api.simulateCall);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const go = async (provider: CallProvider) => {
    setOpen(false);
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
    const call = await start.run(company.id, provider);
    if (provider === "bolna") notify(`Calling ${call.phone_masked}…`);
  };

  const phoneProblem = prefs?.bolna_problem ?? null;
  return (
    <div ref={box} className="relative">
      <button className={`btn ${primary ? "btn-primary" : ""}`} aria-haspopup="menu" aria-expanded={open} disabled={start.busy || Boolean(active)}
        title={active ? "A call is already on" : undefined} onClick={() => setOpen(!open)}>
        <Icon name="phone" size={18} /> {active ? "Call in progress" : "Simulate call"}
      </button>
      {open && (
        <div role="menu" className="menu-pop">
          <button role="menuitem" className="menu-row" onClick={() => void go("browser")}>
            <span className="font-semibold">In-app call</span><span className="text-13 text-soft">Rings here, free</span>
          </button>
          <button role="menuitem" className="menu-row" disabled={Boolean(phoneProblem)} onClick={() => void go("bolna")}>
            <span className="font-semibold">Real phone call</span>
            <span className="text-13 text-soft">{phoneProblem ?? `Rings ${prefs?.phone_masked}, uses Bolna credits`}</span>
          </button>
        </div>
      )}
    </div>
  );
}
