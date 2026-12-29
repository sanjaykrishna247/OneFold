# CLAUDE.md — StartupOS

You are building **OneFold** (working name StartupOS), a Prototype Lab project (B.E. CSE, SKCET).
Brand: the OneFold mark is one sheet folded once (`frontend/src/components/Brand.tsx`, original at
`frontend/public/brand/onefold-logo.png`). Show the product name as "OneFold" everywhere in the UI.
Read this whole file before writing code. Follow it over your own defaults.
Agent system prompts live in `AGENT_PROMPTS.md`. Phase-by-phase tasks live in `BUILD_PROMPTS.md`.

---

## 0. Local environment — macOS, no Docker (Claude Code sets this up)

The student is on a **MacBook (Apple Silicon or Intel), no Docker**. Claude Code installs and
configures everything itself through `scripts/setup_mac.sh`. The script must be **idempotent**
(safe to run again) and print a clear ✓ / ✗ line for each check.

What the script does, in order:
1. **Homebrew**: if `brew` is missing, stop and print the one-line install command for the student
   to run themselves (it needs their password). Do not try to install Homebrew silently.
2. **Postgres + pgvector**: run `brew info pgvector` to find which `postgresql@N` versions it
   supports, prefer 17, then `brew install postgresql@N pgvector` and `brew services start postgresql@N`.
   Add `/opt/homebrew/opt/postgresql@N/bin` (or `/usr/local/opt/...` on Intel) to PATH in `~/.zshrc`
   if `psql` is not found.
3. **Database**: `createdb startupos` if it does not exist;
   `psql startupos -c "CREATE EXTENSION IF NOT EXISTS vector;"`.
4. **Python 3.11**: `brew install python@3.11`; create `backend/.venv` with python3.11;
   `pip install -r backend/requirements.txt`.
5. **Node 20+**: `brew install node` if missing or older; `npm install` in `frontend/`.
6. **.env**: copy `.env.example` to `.env` if missing, fill `DATABASE_URL` with
   `postgresql+asyncpg://$(whoami)@localhost:5432/startupos`, and leave `NVIDIA_API_KEY` empty.
   Then print: "Paste your NVIDIA key into .env (get it free at build.nvidia.com)".
7. **Verify**: connect to the DB, check the `vector` extension, check Python/Node versions, and
   ping NVIDIA chat once **only if** a key is present.
8. Print the next commands: `make migrate`, `make dev`.

Never ask the student for passwords or API keys in chat, and never write the key anywhere except `.env`.
`.env` must be in `.gitignore`.

---

## 1. What we are building

An AI company of department agents that guides first-time Indian founders from a business idea
to a registered, compliant, marketed startup. Every step gives:

1. **Why** — the theory, in plain language
2. **How** — an ordered checklist with official source links
3. **Output** — a generated document the founder approves, edits or rejects

The founder is the boss. A stage unlocks only when the previous stage's outputs are approved.

MVP scope (do not widen without being asked):
- Business types: **Tech startup (Pvt Ltd)** and **Food D2C brand**
- Region: India-wide rules + Tamil Nadu schemes (StartupTN)
- Agents: CEO, Strategy, Compliance, Marketing, Pitch, Customer personas, Investor panel
- Wow features: Boardroom (live agent discussion), Customer personas, Scheme Matcher,
  Investor Panel, Pitch Kit with in-app image generation, Company Health Score
- No video generation. No payments. No real legal filing.

---

## 2. Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│ React + Vite + TypeScript (frontend/)                                │
│  Onboarding · Roadmap · Boardroom · Approvals · Documents · Pitch Kit│
│  Scheme Matcher · Investor Room · Ask chat · Health Score            │
└───────────────┬──────────────────────────────────┬───────────────────┘
                │ REST (JSON)                       │ SSE (live Boardroom)
┌───────────────▼──────────────────────────────────▼───────────────────┐
│ FastAPI (backend/app)                                                 │
│                                                                       │
│  api/        routers: companies, stages, outputs, approvals, chat,    │
│              boardroom, schemes, pitch, images, health                │
│                                                                       │
│  orchestrator/                                                        │
│    ceo.py          plans stages, creates tasks                        │
│    runner.py       runs tasks one at a time (queue), writes messages  │
│    context.py      CompanyContext: shared memory all agents read      │
│                                                                       │
│  agents/   base.py + strategy, compliance, marketing, pitch,          │
│            customer_panel, investor_panel, scheme_matcher             │
│                                                                       │
│  rag/      ingest.py (chunk + embed) · retriever.py (pgvector search) │
│                                                                       │
│  llm/      nim_client.py   chat + embeddings + images                 │
│            rate_limiter.py token bucket, 30 req/min (free tier = 40)  │
│            cache.py        prompt-hash → response cache in Postgres   │
│                                                                       │
│  services/ health_score.py · scheme_rules.py · export.py (later)      │
└───────────────┬──────────────────────────────────┬───────────────────┘
                │ SQLAlchemy 2 (async)              │ HTTPS
┌───────────────▼──────────────┐   ┌───────────────▼───────────────────┐
│ PostgreSQL 17 + pgvector      │   │ NVIDIA API Catalog (free tier)    │
│ companies, stages, tasks,     │   │  chat:   integrate.api.nvidia.com │
│ outputs, agent_messages,      │   │  embed:  integrate.api.nvidia.com │
│ personas, knowledge_chunks,   │   │  image:  ai.api.nvidia.com        │
│ schemes, images, llm_cache    │   └───────────────────────────────────┘
└──────────────────────────────┘
```

### Key design decisions
- **Custom orchestrator, no LangChain/LangGraph.** Plain Python classes. Easier to explain in a viva.
- **Agents run sequentially through one queue** (`runner.py`). Free tier is rate-limited; parallel
  calls cause 429s. The Boardroom still feels live because each message streams over SSE as it is written.
- **CompanyContext** is the single shared memory: business profile + every approved output.
  Each agent receives only the parts it needs (see `context.for_agent(name)`).
- **Structured outputs.** Every agent returns JSON validated by a Pydantic model. On invalid JSON,
  retry once with the validation error appended; then fail the task visibly.
- **RAG with citations.** Compliance and Scheme answers may only use retrieved chunks.
  Every claim carries a `source_url` and `verified_on` date. No chunk → say "not in knowledge base".
- **Cache everything.** `llm_cache` keyed by sha256(model + messages + params). Demo replays cost zero calls.
- **One LLM wrapper.** Swapping provider = change `.env`, never code.

---

## 3. Tech stack

| Layer | Choice |
|---|---|
| Backend | Python 3.11, FastAPI, Uvicorn, SQLAlchemy 2 (async) + asyncpg, Alembic, Pydantic v2 |
| LLM client | `openai` Python SDK pointed at NVIDIA base URL; `httpx` for the image endpoint |
| Retry | `tenacity` (exponential backoff on 429 / 5xx) |
| DB | PostgreSQL 17 + `pgvector`, installed with Homebrew (no Docker) |
| Frontend | React 18 + Vite + TypeScript, React Router, TanStack Query, Zustand (light UI state) |
| Styling | Tailwind CSS with the design tokens in section 9 (no component kit like shadcn defaults) |
| Live updates | Server-Sent Events (`sse-starlette`) |
| Tests | pytest (backend), Vitest (frontend), one Playwright smoke test of the demo flow |
| Dev | `scripts/setup_mac.sh` installs everything; `make setup`, `make migrate`, `make dev`, `make test` |

---

## 4. NVIDIA API Catalog (free tier) — exact details

Sign up at https://build.nvidia.com → get an API key (starts with `nvapi-`). No credit card.

### Limits (design for them)
- About **40 requests per minute**, varies by model and is not published per model.
- 429 "Too Many Requests" can happen even at low traffic. Always retry with backoff.
- It is a **trial service** (NVIDIA API Trial Terms). Fine for a prototype, not production.
- Our limiter: token bucket at **30 req/min** shared across chat + embeddings + images.

### Chat (OpenAI-compatible)
```
POST https://integrate.api.nvidia.com/v1/chat/completions
Authorization: Bearer $NVIDIA_API_KEY
```
```python
from openai import OpenAI
client = OpenAI(base_url="https://integrate.api.nvidia.com/v1", api_key=settings.NVIDIA_API_KEY)
resp = client.chat.completions.create(
    model=settings.LLM_MODEL,          # e.g. "meta/llama-3.3-70b-instruct"
    messages=[{"role": "system", "content": SYSTEM}, {"role": "user", "content": USER}],
    temperature=0.3, max_tokens=1500,
)
```
- Pick the exact model IDs from the catalog page (Models → filter "chat"). Keep them in `.env`.
- `LLM_MODEL` = strong model for CEO / Compliance / Pitch.
  `LLM_MODEL_FAST` = smaller model for personas and short replies.
- Ask for JSON in the prompt and parse it yourself; do not rely on provider-specific JSON modes.

### Embeddings (RAG)
```
POST https://integrate.api.nvidia.com/v1/embeddings
{ "model": "nvidia/nv-embedqa-e5-v5", "input": ["..."], "input_type": "passage" }
```
- `input_type`: `"passage"` when indexing documents, `"query"` when searching.
- Read the embedding dimension from the first response and use it for the `vector(N)` column
  (create the column in the migration after a one-off probe script `scripts/probe_embed_dim.py`).
- With the OpenAI SDK pass `extra_body={"input_type": "passage"}`.

### Image generation (FLUX.1-schnell)
```
POST https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell
Authorization: Bearer $NVIDIA_API_KEY
Accept: application/json
{ "prompt": "...", "mode": "base", "steps": 4, "seed": 0 }
```
- Response: `body["artifacts"][0]["base64"]` → decode → save as JPEG under `storage/images/`.
- Optional fields like width/height: check the model's API reference page before using them.
- Use a random seed per generation; store the seed so "regenerate" vs "same again" both work.

### `.env.example`
```
NVIDIA_API_KEY=nvapi-xxxx
LLM_BASE_URL=https://integrate.api.nvidia.com/v1
LLM_MODEL=meta/llama-3.3-70b-instruct
LLM_MODEL_FAST=meta/llama-3.1-8b-instruct
EMBED_MODEL=nvidia/nv-embedqa-e5-v5
IMAGE_URL=https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell
RATE_LIMIT_RPM=30
DATABASE_URL=postgresql+asyncpg://YOUR_MAC_USERNAME@localhost:5432/startupos
DEMO_MODE=false        # true = serve cached responses only, never call the API
```
(Verify every model ID on build.nvidia.com before first run; IDs change.)

---

## 5. Folder structure

```
startupos/
├── CLAUDE.md  AGENT_PROMPTS.md  BUILD_PROMPTS.md  README.md
├── Makefile  .env.example  .gitignore
├── scripts/setup_mac.sh            # installs + verifies everything (section 0)
├── knowledge/                      # RAG source files (markdown), one file per topic
│   ├── company_types.md  gst.md  udyam.md  startup_india_dpiit.md
│   ├── fssai.md  dpdp_privacy.md  annual_compliance.md
│   ├── lawyer_notes.md             # input from the lawyer; header: name, date, consent
│   └── schemes/  startup_india_seed_fund.md  startuptn.md  msme.md
├── backend/
│   ├── app/
│   │   ├── main.py  config.py  db.py
│   │   ├── models/      # SQLAlchemy models
│   │   ├── schemas/     # Pydantic request/response + agent output schemas
│   │   ├── api/         # routers
│   │   ├── orchestrator/  ceo.py  runner.py  context.py
│   │   ├── agents/      base.py  strategy.py  compliance.py  marketing.py
│   │   │                pitch.py  customer_panel.py  investor_panel.py  scheme_matcher.py
│   │   ├── prompts/     # loaded from AGENT_PROMPTS.md sections at startup
│   │   ├── rag/         ingest.py  retriever.py
│   │   ├── llm/         nim_client.py  rate_limiter.py  cache.py
│   │   └── services/    health_score.py  scheme_rules.py
│   ├── alembic/
│   ├── scripts/         probe_embed_dim.py  ingest_knowledge.py  seed_demo.py  eval_accuracy.py
│   └── tests/
└── frontend/
    └── src/
        ├── app/  routes.tsx  providers.tsx
        ├── pages/  Onboarding  Dashboard  Boardroom  Approvals  Documents
        │           PitchKit  Schemes  InvestorRoom  Ask
        ├── components/  StageTrack  MinutesEntry  ApprovalStamp  DocumentSheet
        │                PersonaCard  HealthGauge  SourceChip  ImageTray
        ├── api/  client.ts  hooks.ts
        ├── styles/  tokens.css  index.css
        └── lib/
```

---

## 6. Data model

| Table | Key columns |
|---|---|
| `companies` | id, founder_name, idea, sector (`tech`/`food`), city, state, team_size, budget_inr, stage, health_score, created_at |
| `stages` | id, company_id, key (`idea`,`validate`,`register`,`comply`,`launch`,`grow`), order, status (`locked`,`active`,`done`) |
| `tasks` | id, company_id, stage_id, agent, title, status (`queued`,`running`,`waiting_approval`,`done`,`failed`), error |
| `outputs` | id, task_id, company_id, agent, kind, title, content_json, version, approval (`pending`,`approved`,`rejected`), founder_note |
| `agent_messages` | id, company_id, agent, kind (`proposal`,`flag`,`revision`,`question`,`note`), text, refs_json, created_at |
| `personas` | id, company_id, type (`customer`/`investor`), name, profile_json |
| `knowledge_chunks` | id, source_file, title, text, source_url, verified_on, embedding vector(N) |
| `schemes` | id, name, authority, eligibility_json, benefits, source_url, verified_on |
| `images` | id, company_id, kind (`logo`,`mockup`,`hero`,`poster`,`social`,`slide_bg`), prompt, seed, path, chosen |
| `llm_cache` | key (sha256), model, response_json, created_at |

---

## 7. Agent system

All agents extend `BaseAgent`:
```python
class BaseAgent:
    name: str                      # "compliance"
    model: str                     # settings.LLM_MODEL or LLM_MODEL_FAST
    output_schema: type[BaseModel]
    async def run(self, ctx: CompanyContext, task: Task) -> AgentResult:
        # 1. build user prompt from ctx.for_agent(self.name) (+ RAG chunks if needed)
        # 2. call llm (cache → limiter → retry)
        # 3. parse + validate JSON; retry once with error
        # 4. write Boardroom message(s) + Output row (approval=pending)
```

Stage → agents:
| Stage | Agents (in order) |
|---|---|
| idea | CEO (roadmap) → Strategy (lean canvas, ICP) |
| validate | Customer panel (personas react) → Strategy (revision) |
| register | Compliance (company type + registration checklist) |
| comply | Compliance (annual calendar + privacy policy draft) |
| launch | Marketing (brand brief, landing copy, 30-day plan) → Customer panel (ad test) → Marketing (revision) → Pitch (Pitch Kit + images) |
| grow | Scheme Matcher → Investor panel → Pitch (revision) |

Boardroom = `agent_messages` streamed over SSE at `GET /api/companies/{id}/boardroom/stream`.
Cross-agent reactions: after an agent finishes, the runner asks the **next** agent for a one-line
reaction (`kind=flag` or `note`) before it starts its own work. Cap: one reaction per handoff.

Guardrails:
- Max 12 LLM calls per stage run. Max tokens per call 1500 (2500 for Pitch).
- Every agent output shown in the UI has a "Why" (theory), "How" (steps), "Output" (artifact).
- Compliance + Scheme outputs must cite chunk ids; the backend maps ids → source links.
  Drop any citation id that was not in the retrieved set.

---

## 8. API routes

```
POST   /api/companies                         create from onboarding form → runs CEO
GET    /api/companies/{id}                    company + stages + health score
POST   /api/companies/{id}/stages/{key}/run   queue the stage's agents
GET    /api/companies/{id}/boardroom/stream   SSE of agent_messages
GET    /api/companies/{id}/outputs?stage=     list outputs
POST   /api/outputs/{id}/approve              → may unlock next stage, recompute health
POST   /api/outputs/{id}/reject  {note}       → agent re-runs with founder_note
PATCH  /api/outputs/{id}         {content}    founder edit (new version)
POST   /api/companies/{id}/chat  {agent, q}   RAG answer with citations
POST   /api/companies/{id}/personas/ask {q}   each customer persona answers
GET    /api/companies/{id}/schemes            matches with reasons
POST   /api/companies/{id}/pitch/session      start investor Q&A
POST   /api/pitch/sessions/{id}/answer {text} next question or final score
POST   /api/companies/{id}/images {kind}      generate image; GET returns list
POST   /api/images/{id}/choose
GET    /api/health
```

---

## 9. UI design system — "The Company File"

Concept: the product is the founder's **company file** moving desk to desk through an Indian office.
Documents look like real papers. The Boardroom reads like a **minutes book**, not a chat app.
The one bold, memorable element: the **rubber-stamp "Approved" impression** that lands on a
document when the founder approves it, in the palette's `--stamp` colour. Everything else
stays quiet and disciplined.

### Colour tokens (`styles/tokens.css`)
OneFold has one palette, **Stone**; there is no colour switcher. Never hard-code a hex in a component; always use the token.
Do not go back to a navy, white or pale grey look.

| Token | Stone | Use |
|---|---|---|
| `--ink` | `#2B2926` | Primary text, headings, primary buttons |
| `--paper` | `#F1EEEA` | App background |
| `--sheet` | `#FFFEFC` | Document surfaces |
| `--wash` | `#E3DDD3` | Tinted panels, such as company health |
| `--frame` / `--on-frame` | `#D6CEC2` / `#2B2926` | Top bar and side bar, and text on them |
| `--folder` / `--on-folder` | `#3D3A36` / `#F7F3ED` | Company file, current page, and text on them |
| `--rule` | `#D0C9BF` | Hairlines, table rules, ledger lines |
| `--stamp` | `#A83C12` | Approve stamp, active stage, focus ring |
| `--seal` | `#2C6038` | Done / approved state, positive scores |
| `--brass` | `#8F6000` | Schemes and funding highlights only |
| `--flag` | `#A01F45` | Compliance flags, errors |

Agent identity = a small round ink seal with the agent's initial, coloured by ink, stamp, seal, brass,
`--marketing` or `--pitch`. No avatars or emoji.

### Typography
- Interface + headings: **Familjen Grotesk** (Google Fonts), weights 500/600/700.
- Generated documents (DocumentSheet, minutes text): **Source Serif 4**, 400/600, line-height 1.6.
- Scale (px): 13 · 15 · 17 · 21 · 27 · 36 · 48. Body 15 interface / 17 document. Line length ≤ 72ch.
- Sentence case everywhere. No all-caps labels, no monospace labels, no arrows appended to buttons.

### Layout
```
┌──────────────────────────────────────────────────────────────────┐
│ StartupOS   Organic Millet Co.            Health 62 ◔   Arun ▾   │
├──────────────────────────────────────────────────────────────────┤
│ Idea ── Validate ── Register ── Comply ── Launch ── Grow         │  ← StageTrack (file moving desks)
│  ●         ●          ◐           ○         ○        ○           │
├───────────────┬──────────────────────────────────────────────────┤
│ Company file  │  Register: choose your company type              │
│  Dashboard    │  ┌──────────── DocumentSheet ─────────────────┐  │
│  Boardroom    │  │ Why  · How  · Output   (tabs)              │  │
│  Approvals 3  │  │ serif document text, numbered steps,       │  │
│  Documents    │  │ source chips under each claim              │  │
│  Pitch kit    │  │                       [ APPROVED stamp ]   │  │
│  Schemes      │  └────────────────────────────────────────────┘  │
│  Investor room│  Approve   Edit   Ask for changes                │
│  Ask          │                                                  │
└───────────────┴──────────────────────────────────────────────────┘
```
- Left-aligned everywhere. Sidebar 232px; content max 880px.
- Boardroom (MinutesEntry): timestamp + agent seal in a left margin column (120px), text in serif,
  `flag` entries get a thin `--flag` left rule, `revision` entries reference what changed.
- Cards are not the default container. Use sheets with hairline rules; vary radius by hierarchy
  (sheet 4px, button 6px, chip 999px).
- Health score: a semicircle gauge with four labelled segments (Strategy, Legal, Marketing, Governance).
- Persona answers: compact profile line (name, age, one-line context) then their quote in serif.

### Motion
- The stamp: on approve, scale 1.15 → 1 with a slight rotation (−8°) and ink opacity 0 → 0.9, 220ms.
- New Boardroom entries: appear in place with a 120ms opacity fade. Nothing else animates on load.
- Respect `prefers-reduced-motion` (stamp appears without motion).

### Copy rules
- Name things by what the founder understands: "Registration checklist", not "compliance output".
- Buttons say what happens: "Approve", "Ask for changes", "Generate 3 logos", "Start pitch practice".
- Errors explain and direct: "NVIDIA's free tier is busy. Retrying in 20 seconds." Never vague.
- Empty states invite action: "No documents yet. Run the Idea stage to get your first plan."
- Legal disclaimer, always visible on Compliance sheets:
  "Guidance from official sources, not legal advice. Check key steps with a CA or lawyer."
- Persona disclaimer: "Simulated feedback. Validate with real customers."

### Quality floor
Responsive to 375px (sidebar becomes a bottom sheet), visible keyboard focus (`--stamp` 2px ring),
WCAG AA contrast, semantic HTML, every image has alt text.

---

## 10. Rules for Claude Code

1. Build one phase from `BUILD_PROMPTS.md` at a time. Stop at the end of each phase, run tests,
   summarise what changed, and wait.
2. Never hard-code API keys or model IDs. Read from `config.py` (pydantic-settings).
3. Every LLM call goes through `llm/nim_client.py` (cache → limiter → retry). No direct SDK calls elsewhere.
4. Agents never invent legal facts. If retrieval returns nothing relevant, the output says so.
5. Keep functions small and typed. Add a docstring to each agent explaining its inputs and outputs
   (the student must explain this in a viva).
6. After each phase, write a short `docs/phase-N.md`: what was built, how it works, how to demo it.
7. Commit after every working phase with a clear message.
8. Do not add features outside this file without asking.
