import type { Stage } from "../api/types";
import { FileIcon } from "./bits";

const WORDS = { done: "approved", active: "file is here", locked: "locked" };

/** Six desks in order. The company file sits on the desk that is working on it. */
export function StageTrack({ stages }: { stages: Stage[] }) {
  const active = stages.findIndex((s) => s.status === "active");
  const at = active === -1 ? stages.length - 1 : active;
  return (
    <nav aria-label="Stages">
      <ol className="track">
        <li aria-hidden="true" className="track-line">
          <span className="track-fill" style={{ width: `${(at / (stages.length - 1)) * 100}%` }} />
        </li>
        {stages.map((s) => (
          <li key={s.key} aria-current={s.status === "active" ? "step" : undefined} className="relative text-center">
            <span className="grid h-10 place-items-center">
              {s.status === "done" && (
                <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                  <circle cx="11" cy="11" r="11" fill="var(--seal)" />
                  <path d="m6.5 11.5 3 3 6-7" fill="none" stroke="var(--sheet)" strokeWidth="2" />
                </svg>
              )}
              {s.status === "locked" && <span className="size-3.5 rounded-full border-2 border-[var(--rule-strong)] bg-paper" />}
            </span>
            <span className={`text-13 font-semibold sm:text-15 ${s.status === "locked" ? "text-soft" : ""} ${s.status === "active" ? "text-stamp" : ""}`}>
              {s.label}
            </span>
            <span className="sr-only">, {WORDS[s.status]}</span>
          </li>
        ))}
        {active !== -1 && (
          <li aria-hidden="true" className="track-file" style={{ left: `${((at + 0.5) / stages.length) * 100}%` }}>
            <FileIcon />
          </li>
        )}
      </ol>
    </nav>
  );
}
