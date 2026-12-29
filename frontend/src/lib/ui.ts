import { create } from "zustand";

interface UiState {
  toast: string | null;
  notify: (message: string) => void;
  clear: () => void;
}

export const useUi = create<UiState>((set) => ({
  toast: null,
  notify: (toast) => set({ toast }),
  clear: () => set({ toast: null }),
}));
