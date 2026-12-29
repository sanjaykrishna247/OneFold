import { create } from "zustand";
import type { ChatAnswer, PersonaAnswer } from "../api/types";

export type AskResult = { id: number; question: string } & ({ who: "legal"; reply: ChatAnswer } | { who: "customers"; reply: PersonaAnswer[] });

/** Keeps questions on the Ask page while the founder looks at other pages. Belongs to one company file. */
export const useAskHistory = create<{ companyId: string | null; results: AskResult[]; add: (companyId: string, result: AskResult) => void }>((set) => ({
  companyId: null,
  results: [],
  add: (companyId, result) => set((s) => ({ companyId, results: [result, ...(s.companyId === companyId ? s.results : [])] })),
}));
