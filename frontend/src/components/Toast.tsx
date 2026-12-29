import { useEffect } from "react";
import { useUi } from "../lib/ui";

export function Toast() {
  const { toast, clear } = useUi();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(clear, 4000);
    return () => clearTimeout(timer);
  }, [toast, clear]);
  return (
    <div role="status" className="no-print pointer-events-none fixed inset-x-4 top-4 z-30 flex justify-center">
      {toast && (
        <div className="pointer-events-auto flex items-center gap-5 rounded-[10px] bg-ink shadow-xl py-2 pl-5 pr-2 text-sheet">
          {toast}
          <button className="min-h-9 rounded px-3 font-semibold underline underline-offset-3" onClick={clear}>Dismiss</button>
        </div>
      )}
    </div>
  );
}
