/** Shapes returned by the FastAPI backend (backend/app/services/files.py). */

export type StageKey = "idea" | "validate" | "register" | "comply" | "launch" | "grow";
export type StageStatus = "locked" | "active" | "done";
export type Sector = "tech" | "food";
export type AgentKey =
  | "ceo" | "strategy" | "compliance" | "marketing" | "pitch"
  | "customer_panel" | "investor_panel" | "scheme_matcher" | "founder" | "system";
/** Stage lines and founder notes, then the Boardroom conversation: founder messages, agent replies,
 * a reply being written (thinking), one that could not be written (failed), and grey system lines. */
export type MessageKind = "proposal" | "flag" | "revision" | "question" | "note" | "message" | "reply" | "thinking" | "failed" | "system";
export type NoteTag = "fact" | "constraint" | "preference" | "decision";
export type Approval = "pending" | "approved" | "rejected";
export type HealthSegment = "strategy" | "legal" | "marketing" | "governance";

export interface CompanyInput {
  name: string;
  founder_name: string;
  idea: string;
  sector: Sector;
  city: string;
  state: string;
  team_size: number;
  budget_inr: number;
}

export interface AgendaItem { agent: AgentKey; kind: MessageKind; title: string; done: boolean }

export interface Stage {
  key: StageKey;
  label: string;
  goal: string;
  focus: string[];
  status: StageStatus;
  played: number;
  total: number;
  agenda: AgendaItem[];
}

export interface Health {
  overall: number;
  segments: { key: HealthSegment; label: string; approved: number; required: number; points: number }[];
}

/** The onboarding form: the company plus optional contact details and two opt-ins (CALL_FEATURE.md). */
export interface NewCompanyInput extends CompanyInput {
  email?: string; phone?: string; call_opt_in?: boolean; email_opt_in?: boolean;
}

export interface Company extends CompanyInput {
  id: number;
  is_sample: boolean;
  created_at: string;
  welcome_note: string;
  stages: Stage[];
  running: AgentKey | null;
  paused: boolean;
  mode: "ai" | "template";
  health: Health;
}

export interface Source { id: string; title: string; source_url: string; verified_on: string | null }

export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string; cites?: string[] }
  | { type: "list"; items: string[] }
  | { type: "canvas"; cells: { title: string; items: string[]; area: string }[] }
  | { type: "steps"; items: { title: string; detail: string; cites?: string[] }[] }
  | { type: "table"; head: string[]; rows: string[][] };

export interface OutputContent { why: string; how: string[]; blocks: Block[]; data?: unknown }

export interface Output {
  id: number;
  kind: string;
  stage: StageKey;
  agent: AgentKey;
  segment: HealthSegment;
  title: string;
  content: OutputContent;
  version: number;
  approval: Approval;
  founder_note: string | null;
  approved_at: string | null;
  history: { version: number; content: OutputContent; saved_at: string }[];
  done_steps: string[];
  source: "template" | "ai";
  created_at: string;
}

export interface AgentMessage {
  id: number;
  stage: StageKey;
  agent: AgentKey;
  kind: MessageKind;
  text: string;
  output_id: number | null;
  meta: MessageMeta;
  created_at: string;
}

export interface MessageMeta {
  mentions?: AgentKey[];
  also?: AgentKey[];
  handoff_from?: AgentKey | null;
  /** On your message: the department that answers, and your words without the mention. */
  agent?: AgentKey | null;
  route_text?: string;
  /** Tools the agent used for this reply, and the pages or web results it cites. */
  tools?: ToolUse[];
  links?: SourceLink[];
  /** While a tool runs: which one, and the line to show ("Legal is reading an official page…"). */
  tool?: string;
  tool_label?: string;
  routed_to?: AgentKey;
  reply_to?: number;
  state?: "queued" | "thinking" | "done" | "failed";
  retry?: boolean;
  cites?: string[];
  routed_by?: "ceo";
  reason?: string;
  disclaimer?: string;
  filed_version?: number;
  ask_which?: string[];
  offer_note?: boolean;
  saved_note_id?: number;
  note_id?: number;
  tag?: NoteTag | null;
  legacy_note?: boolean;
}

export interface FounderNote { id: number; text: string; tag: NoteTag | null; active: boolean; created_at: string; updated_at: string }
export interface NotesList { notes: FounderNote[]; count: number; limit: number }
export interface SentMessage { message: AgentMessage; line: AgentMessage; duplicate: boolean }
export interface NoteResult {
  status: "saved" | "confirm";
  message: string;
  reason: "question" | "duplicate" | null;
  note: FounderNote | null;
  replaced: FounderNote | null;
  similar: FounderNote | null;
}

export interface Persona { id: string; name: string; age: number; context: string }
export interface PersonaAnswer { persona: Persona; answer: string; would_buy: "yes" | "maybe" | "no" }
export interface ChatAnswer { answer: string; cites: string[]; found: boolean }

export interface SchemeMatch {
  id: string;
  scheme: string;
  authority: string;
  status: "likely eligible" | "check eligibility" | "not eligible";
  why: string;
  benefits: string;
  next_step: string;
  cites: string[];
}

export interface Slide { n: number; title: string; headline: string; bullets: string[]; speaker_notes: string; why_this_slide: string }

export interface LogoImage {
  id: number;
  kind: string;
  style: string;
  prompt: string;
  seed: number;
  batch: number;
  /** A generated picture file, or null when the app draws the logo itself. */
  url: string | null;
  drawn_id: string | null;
}

export interface PitchKit {
  slides: Slide[];
  elevator_pitch: string;
  deck_tool_prompt: string;
  palette: { name: string; hex: string }[];
  fonts: { heading: string; body: string };
  filed: boolean;
  output_id: number | null;
  logos: LogoImage[];
  chosen: LogoImage | null;
}

export interface InvestorQuestion { investor: string; angle: string; question: string }

export interface PitchResult {
  scores: { value: number; tip: string }[];
  overall: number;
  verdict: string;
  method: "checks" | "ai";
  top_strengths?: string[];
  top_fixes?: string[];
}

export interface PitchSession {
  id: number;
  index: number;
  total: number;
  question: InvestorQuestion | null;
  questions: InvestorQuestion[];
  answers: string[];
  result: PitchResult | null;
}

export interface Health_ { status: string; mode: "ai" | "template"; demo_mode: boolean; models: { chat: string; fast: string; embed: string } | null }

/* "CEO calls you" (CALL_FEATURE.md) */
export type CallProvider = "browser" | "bolna";

export interface CallSettings {
  phone_set: boolean; phone_masked: string; opted_in: boolean; provider: CallProvider; quiet_hours: string;
  paused_until: string | null; callback_at: string | null; bolna_problem: string | null;
  call_after_minutes: number; cooldown_minutes: number; last_cost: number | null;
  email_set: boolean; email_masked: string; email_opt_in: boolean; email_ready: boolean;
}

export interface EmailItem {
  id: number; output_id: number | null; trigger: "filed" | "call"; to: string; subject: string; html: string;
  status: "sent" | "outbox" | "failed"; error: string | null; created_at: string;
}

export interface CallIntent {
  intent: "approve" | "explain" | "snooze" | "none"; output_id: number | null; snooze_minutes: number | null;
  question: string | null; evidence: string | null; voice_confirmed?: boolean;
}

export interface CallFacts {
  founder_name: string; company_name: string; stage: string; health_score: number;
  pending: { id: number; title: string; department: string; waiting: string }[];
  briefed: { id: number; title: string; points: string[] } | null; more_waiting: number; emailed: boolean;
}

export interface Call {
  id: number; trigger: "watchdog" | "simulate" | "callback" | "fallback"; provider: CallProvider; status: string; active: boolean;
  phone_masked: string; briefing: { facts?: CallFacts; source?: "ai" | "template" }; script: string; transcript: string;
  duration_s: number | null; cost: number | null; recording_url: string | null; error: string | null;
  intent: CallIntent | null; intent_status: "pending_confirm" | "confirmed" | "dismissed" | "voice_approved" | "undone" | "none";
  briefed_output_id: number | null; voice_approved_at: string | null;
  created_at: string; answered_at: string | null; ended_at: string | null;
}

export interface ToolUse { tool: string; label: string; ok: boolean; ms: number }
export interface SourceLink { id: string; title: string; url: string; kind: "page" | "official" | "web" | "document"; date: string | null }

export interface Credit { used: number; cap: number }
export interface KnowledgeSource {
  id: string; title: string; url: string; origin: "file" | "live"; agent: string; business_type: string | null; state: string | null;
  passages: number; checked: string | null; stale: boolean;
}
export interface KnowledgeData {
  sources: KnowledgeSource[];
  usage: { day: Credit; month: Credit; web_day: Credit; web_month: Credit; ready: boolean };
  stale_days: number; cache_days: number; domains: string[];
}
export interface RefreshResult { refreshed: string[]; old: number; message: string; usage: KnowledgeData["usage"] }

/* Sign-in (backend/app/auth.py) */
export interface AuthState { auth_required: boolean; signed_in: boolean; email: string | null }
