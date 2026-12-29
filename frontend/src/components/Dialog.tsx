import { type ReactNode, useEffect, useId, useRef } from "react";
import { Icon } from "./Icon";

/** Modal built on the native dialog, which handles focus and the Escape key. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog ref={ref} className="dialog no-print" aria-labelledby={id} onClose={onClose} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {open && (
        <>
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={id} className="text-27">{title}</h2>
            <button type="button" className="btn btn-icon -mr-2 -mt-2" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}
