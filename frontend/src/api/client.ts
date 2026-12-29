/** Calls to the FastAPI backend. Vite forwards /api to http://localhost:8000 during development. */
import type {
  AgentMessage, Call, FounderNote, NoteResult, NoteTag, NotesList, SentMessage, CallProvider, CallSettings, EmailItem, NewCompanyInput, ChatAnswer, Company, CompanyInput, Health_, LogoImage, Output, OutputContent, PersonaAnswer, PitchKit,
  PitchSession, SchemeMatch, Source, StageKey, KnowledgeData, RefreshResult, AuthState,
} from "./types";

export const SIGNED_OUT = "onefold:signed-out";
export const STREAM_ORIGIN = (import.meta.env.VITE_STREAM_ORIGIN ?? "").replace(/\/$/, "");

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init?.method ?? "GET",
      headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new Error("The OneFold server is not answering. Start it with make dev, then try again.");
  }
  // The session ended (or never started): the sign-in gate (app/AuthGate.tsx) shows the sign-in page.
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SIGNED_OUT));
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.detail ?? `The server could not do that (error ${res.status}).`), { status: res.status });
  return data as T;
}

const post = <T,>(path: string, body: unknown = {}) => call<T>(path, { method: "POST", body });

const put = <T,>(path: string, body: unknown) => call<T>(path, { method: "PUT", body });

export const api = {
  health: () => call<Health_>("/health"),
  me: () => call<AuthState>("/auth/me"),
  signIn: (email: string, password: string) => post<{ signed_in: boolean; email: string | null }>("/auth/login", { email, password }),
  signOut: () => post<{ signed_in: boolean }>("/auth/logout"),
  sources: () => call<Record<string, Source>>("/sources"),
  knowledge: () => call<KnowledgeData>("/knowledge"),
  refreshKnowledge: () => post<RefreshResult>("/knowledge/refresh"),

  createCompany: (input: NewCompanyInput) => post<Company>("/companies", input),
  openSample: () => post<Company>("/companies/sample"),
  getCompany: (id: number) => call<Company>(`/companies/${id}`),
  updateCompany: (id: number, input: Partial<CompanyInput>) => call<Company>(`/companies/${id}`, { method: "PATCH", body: input }),
  deleteCompany: (id: number) => call<void>(`/companies/${id}`, { method: "DELETE" }),

  runStage: (id: number, key: StageKey) => post<Company>(`/companies/${id}/stages/${key}/run`),
  setPaused: (id: number, paused: boolean) => post<Company>(`/companies/${id}/pause`, { paused }),
  getMessages: (id: number) => call<AgentMessage[]>(`/companies/${id}/boardroom`),
  sendMessage: (id: number, text: string, mentions: string[], idempotency_key: string) =>
    post<SentMessage>(`/companies/${id}/messages`, { text, mentions, idempotency_key }),
  retryMessage: (id: number, message: number) => post<AgentMessage>(`/messages/${message}/retry?company_id=${id}`),
  saveAsNote: (id: number, message: number, force = false) => post<NoteResult>(`/messages/${message}/save-as-note?company_id=${id}`, { force }),
  notes: (id: number) => call<NotesList>(`/companies/${id}/notes`),
  addNote: (id: number, text: string, force = false) => post<NoteResult>(`/companies/${id}/notes`, { text, force }),
  editNote: (id: number, note: number, body: Partial<{ text: string; tag: NoteTag | null; active: boolean }>) =>
    call<FounderNote>(`/notes/${note}?company_id=${id}`, { method: "PATCH", body }),
  deleteNote: (id: number, note: number) => call<void>(`/notes/${note}?company_id=${id}`, { method: "DELETE" }),
  streamPass: (id: number) => call<{ pass: string | null }>(`/auth/stream-pass?company_id=${id}`),
  /** Local: the stream goes through Vite like every call. Live: VITE_STREAM_ORIGIN is the backend (Render), because
   * a stream through Vercel's forwarding may be held back; it carries a pass instead of the cookie. */
  streamUrl: (id: number, pass?: string | null) =>
    `${STREAM_ORIGIN}/api/companies/${id}/boardroom/stream${pass ? `?pass=${encodeURIComponent(pass)}` : ""}`,

  getOutputs: (id: number) => call<Output[]>(`/companies/${id}/outputs`),
  approve: (output: number) => post<Output>(`/outputs/${output}/approve`),
  reject: (output: number, note: string) => post<Output>(`/outputs/${output}/reject`, { note }),
  reopen: (output: number) => post<Output>(`/outputs/${output}/reopen`),
  edit: (output: number, content: OutputContent) => call<Output>(`/outputs/${output}`, { method: "PATCH", body: { content } }),
  restoreVersion: (output: number, version: number) => post<Output>(`/outputs/${output}/restore`, { version }),
  toggleStep: (output: number, step: string) => post<Output>(`/outputs/${output}/steps`, { step }),

  agentChat: (id: number, agent: string, q: string) =>
    post<{ answer: string; cites: string[]; source: "ai" | "template" | "error" }>(`/companies/${id}/agents/${agent}/chat`, { q }),
  chat: (id: number, q: string) => post<ChatAnswer>(`/companies/${id}/chat`, { q, agent: "compliance" }),
  askPersonas: (id: number, q: string) => post<PersonaAnswer[]>(`/companies/${id}/personas/ask`, { q }),
  getSchemes: (id: number) => call<SchemeMatch[]>(`/companies/${id}/schemes`),

  getPitch: (id: number) => call<PitchKit>(`/companies/${id}/pitch`),
  generateImages: (id: number, kind: LogoImage["kind"] = "logo") => post<PitchKit>(`/companies/${id}/images`, { kind }),
  chooseImage: (image: number) => post<PitchKit>(`/images/${image}/choose`),

  callSettings: (id: number) => call<CallSettings>(`/companies/${id}/call-settings`),
  saveCallSettings: (id: number, body: Partial<{ phone_e164: string; opted_in: boolean; provider: CallProvider; quiet_hours: string; email_opt_in: boolean }>) =>
    put<CallSettings>(`/companies/${id}/call-settings`, body),
  simulateCall: (id: number, provider: CallProvider) => post<Call>(`/companies/${id}/calls/simulate`, { provider }),
  calls: (id: number) => call<Call[]>(`/companies/${id}/calls`),
  activeCall: (id: number) => call<Call | null>(`/companies/${id}/calls/active`),
  answerCall: (callId: number) => post<Call>(`/calls/${callId}/answer`),
  replyCall: (callId: number, text: string) => post<{ reply: string; end: boolean; call: Call }>(`/calls/${callId}/browser-reply`, { text }),
  endCall: (callId: number, declined = false) => post<Call>(`/calls/${callId}/end`, { declined }),
  confirmCall: (callId: number) => post<{ call: Call; output?: Output }>(`/calls/${callId}/intent/confirm`),
  dismissCall: (callId: number) => post<Call>(`/calls/${callId}/intent/dismiss`),
  undoVoiceApproval: (callId: number) => post<Call>(`/calls/${callId}/undo`),
  emails: (id: number) => call<EmailItem[]>(`/companies/${id}/emails`),
  pauseCalls: (id: number, minutes: number | null) => post<CallSettings>(`/companies/${id}/calls/pause`, { minutes }),
  resumeCalls: (id: number) => call<CallSettings>(`/companies/${id}/calls/pause`, { method: "DELETE" }),

  pitchSessions: (id: number) => call<{ id: number; overall: number; at: string }[]>(`/companies/${id}/pitch/sessions`),
  startSession: (id: number) => post<PitchSession>(`/companies/${id}/pitch/session`),
  answer: (session: number, text: string) => post<PitchSession>(`/pitch/sessions/${session}/answer`, { text }),
};
