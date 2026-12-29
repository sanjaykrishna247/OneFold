import { create } from "zustand";

export interface ChatLine { from: "you" | "agent"; text: string; cites?: string[]; at: string }
const KEY = "onefold-agent-chats";

function read(): Record<string, ChatLine[]> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

/** Each department's private chat, kept in this browser per company. */
export const useAgentChats = create<{ chats: Record<string, ChatLine[]>; add: (thread: string, line: ChatLine) => void; clear: (thread: string) => void }>((set, get) => ({
  chats: read(),
  add: (thread, line) => {
    const chats = { ...get().chats, [thread]: [...(get().chats[thread] ?? []), line].slice(-60) };
    try { localStorage.setItem(KEY, JSON.stringify(chats)); } catch { /* kept for this visit */ }
    set({ chats });
  },
  clear: (thread) => {
    const chats = { ...get().chats };
    delete chats[thread];
    try { localStorage.setItem(KEY, JSON.stringify(chats)); } catch { /* kept for this visit */ }
    set({ chats });
  },
}));
