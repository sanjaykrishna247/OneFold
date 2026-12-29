import { create } from "zustand";

const KEY = "startupos-company";
const read = () => {
  try {
    return Number(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
};

/** Which company file this browser has open. The file itself lives on the server. */
export const useCurrentFile = create<{ id: number | null; open: (id: number | null) => void }>((set) => ({
  id: read(),
  open: (id) => {
    try {
      if (id) localStorage.setItem(KEY, String(id));
      else localStorage.removeItem(KEY);
    } catch {
      // Without storage the file stays open for this visit only.
    }
    set({ id });
  },
}));
