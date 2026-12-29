<div align="center">

<img src="frontend/public/brand/onefold-logo.png" alt="OneFold logo: one sheet folded once" width="96" />

# OneFold

**An AI company of department agents that takes a first-time Indian founder from an idea to a registered, compliant, marketed startup.**

[Live demo](https://onefoldai.vercel.app) · [How it works](#how-it-works) · [Run it locally](#run-it-locally) · [Deploy](docs/deploy.md)

![React](https://img.shields.io/badge/React_18-2B2926?logo=react&logoColor=F1EEEA)
![TypeScript](https://img.shields.io/badge/TypeScript-2B2926?logo=typescript&logoColor=F1EEEA)
![FastAPI](https://img.shields.io/badge/FastAPI-2B2926?logo=fastapi&logoColor=F1EEEA)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_+_pgvector-2B2926?logo=postgresql&logoColor=F1EEEA)
![Three.js](https://img.shields.io/badge/Three.js-2B2926?logo=threedotjs&logoColor=F1EEEA)
![NVIDIA NIM](https://img.shields.io/badge/NVIDIA_NIM-2B2926?logo=nvidia&logoColor=F1EEEA)

</div>

![The Boardroom: a 3D office where the department agents meet, with the minutes book beside it](docs/screenshots/boardroom.png)

Starting a company in India means learning company law, GST, FSSAI, Udyam, DPIIT recognition, state schemes, branding and pitching all at once, usually from scattered government portals and paid consultants. OneFold gives the founder a staff instead. A CEO agent plans the journey, and a team of specialist agents does the work, one desk at a time.

Every step gives the founder three things:

1. **Why**: the theory, in plain language.
2. **How**: an ordered checklist, with links to the official source for each step.
3. **Output**: a finished document the founder can approve, edit or send back with a note.

The founder stays the boss. A stage unlocks only when the founder has approved every document from the stage before it.

---

## The journey

The company file moves through six stages, and each stage has its own agents:

| Stage | What happens | Agents |
|---|---|---|
| **Idea** | Roadmap, lean canvas, first-customer profile | CEO, Planner |
| **Validate** | Five simulated customers react to the plan; the plan is revised | Customer panel, Planner |
| **Register** | Company type recommendation and registration checklist | Legal |
| **Comply** | Annual compliance calendar and a privacy policy draft | Legal |
| **Launch** | Brand brief, landing-page copy, 30-day plan, ad test, pitch kit with images | Marketing, Customer panel, Pitch |
| **Grow** | Matching government schemes, investor practice, pitch revision | Scheme matcher, Investor panel, Pitch |

There are two business types to start with: a tech startup (Pvt Ltd) and a food D2C brand. The rules cover India as a whole, plus Tamil Nadu's StartupTN programmes.

## Features

### A Boardroom you can watch
The agents work in a 3D office built entirely in code: desks, people, a meeting table, with no downloaded models. When an agent speaks, its figure turns and talks while the line streams into a **minutes book** beside the scene over Server-Sent Events. After each agent finishes, the next one adds a one-line reaction, such as a flag, a note or a question, before starting its own work. You can also put a question to a single department, and only that agent answers.

### Documents that read like real papers
Each output is a typeset sheet with Why, How and Output tabs. Approving it lands a rubber-stamp "Approved" impression on the page. "Ask for changes" sends your note back to the agent, which rewrites the document as a new version. Edits you make yourself are kept as versions too.

<p>
<img src="docs/screenshots/document.png" alt="A lean canvas document with Why, How and Output tabs" width="49%" />
<img src="docs/screenshots/dashboard.png" alt="The dashboard with the company health gauge and the stage track" width="49%" />
</p>

### Legal answers with sources, never invented
Legal and the Scheme matcher answer **only** from retrieved passages. Every claim carries a source link and a "verified on" date. If no source covers a question, the answer says "not in the knowledge base" instead of guessing. A post-check finds any scheme, act or acronym that appears in none of the cited sources, and has the agent rewrite the answer once without it.

The knowledge comes from two places:
- A hand-checked **knowledge folder** covering company types, GST, Udyam, DPIIT, FSSAI, DPDP privacy, annual compliance, organic labels and schemes.
- **Live official pages**, read through Firecrawl from an allow-list of 14 government domains. Pages are cached for 30 days, and daily and monthly credit caps keep the bill at zero.

<p>
<img src="docs/screenshots/knowledge.png" alt="The Knowledge page with Firecrawl credit caps and the saved official sources" width="49%" />
<img src="docs/screenshots/schemes.png" alt="The Scheme matcher listing StartupTN and Startup India Seed Fund with reasons" width="49%" />
</p>

### Agents that use tools
The agents call 18 typed tools in a tool-calling loop. Among them:
- searching the knowledge base and the company's own memory
- reading and mapping official sites, and searching the web
- asking the customer panel a question
- generating images
- filing a new version of a document
- routing a question to another department
- booking a callback

The **Agents** page draws the organisation as a graph you can rearrange. Click any card to chat with that agent directly.

![The Agents graph: the CEO above Planner, Legal, Marketing and Schemes, with Customers, Pitch and Investors below](docs/screenshots/agents.png)

### Practice and polish
- **Customer personas**: five simulated buyers, built from the approved first-customer profile, each answer your question in their own voice.
- **Investor room**: three simulated investors (the sceptic, the tech investor and the market expert) ask six hard questions, then score your answers.
- **Pitch kit**: ten slides with speaker notes, a 30-second pitch, a one-pager and a brand palette, plus logos, mockups and posters generated in the app with FLUX.1-schnell. "Regenerate" gives a new image; "same again" reuses the stored seed.
- **Company health score**: a gauge built from four parts (Strategy, Legal, Marketing and Governance) that moves as documents are approved.
- **Calls from the CEO**: talk to the CEO in the browser for free, or get a real phone call through Bolna. A summary of the call follows by email.

### Signed in, kept private
Access requires signing in. The password is stored only as a PBKDF2-SHA256 hash (600,000 rounds). Sessions use an HMAC-signed HttpOnly cookie, and five wrong attempts lock sign-in for five minutes. The live Boardroom stream crosses domains using a short-lived, company-scoped stream pass instead of the cookie.

<img src="docs/screenshots/signin.png" alt="The sign-in page styled as a closed company file stamped By invitation" width="70%" />

---

## How it works

```
 Browser ──► Vercel (React SPA) ──/api/* rewrite──► Render (FastAPI) ──► Supabase Postgres + pgvector
    │                                                    ▲   │
    └──────────── SSE Boardroom stream (stream pass) ────┘   ├──► NVIDIA NIM: chat, embeddings, FLUX images
                                                             ├──► Firecrawl: official government pages
                                                             └──► Bolna (calls) · Resend (email)
```

**A custom orchestrator, with no LangChain.** The orchestrator is plain Python classes that are easy to read end to end. The CEO plans the stages. The runner (`orchestrator/runner.py`) works through tasks one at a time from a single queue, because the free tier is rate-limited and parallel calls cause 429 errors. The Boardroom still feels live because every message streams as soon as it is written.

**One shared memory.** `CompanyContext` holds the business profile and every approved output. `context.for_agent(name)` gives each agent only the parts it needs.

**Structured outputs.** Every agent returns JSON that is checked against a Pydantic model. If the JSON is invalid, the agent retries once with the validation error included; after that, the task fails visibly instead of silently.

**One LLM gateway.** Every model call goes through `llm/nim_client.py`:

```
cache (sha256 of model + messages + params)  →  token-bucket limiter (30 req/min)  →  retry with backoff
```

Replaying a demo costs zero API calls, and switching providers is a change to `.env`, not to code. The tool loop falls back to a second model if the first one stalls.

**RAG with citations.** Knowledge passages are embedded with `nv-embedqa-e5-v5` and searched with pgvector. Agents cite passages by id, and the backend maps each id to its source link. Any id that was not in the retrieved set is dropped.

**Built for the free tier.** It runs on the free tiers of NVIDIA NIM, Render, Vercel, Supabase and Firecrawl, with caps enforced in code.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 18, Vite 6, TypeScript 5.9, TanStack Query 5, Zustand 5, React Router |
| 3D | three.js, React Three Fiber 8, drei |
| Styling | Tailwind CSS 4 with design tokens ("The Company File" system: one Stone palette, Familjen Grotesk and Source Serif 4) |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2 (async), Pydantic v2, sse-starlette, tenacity |
| Database | PostgreSQL 17 + pgvector (Supabase) in production, SQLite for local development |
| AI | NVIDIA NIM: Nemotron chat models, NV-EmbedQA embeddings, FLUX.1-schnell images |
| Integrations | Firecrawl (official sources), Bolna (voice calls), Resend (email) |
| Hosting | Vercel (frontend), Render (API), Supabase (database) |
| Tests | pytest (120 tests, run against both SQLite and Postgres) and Vitest |

## Run it locally

You need macOS with Homebrew. The setup script installs and checks everything else, and is safe to run again.

```bash
scripts/setup_mac.sh     # Python, Node, database and dependencies, printing ✓ / ✗ for each check
make migrate             # create tables and load the knowledge folder
make password            # choose the sign-in email and password (stored as a hash in .env)
make dev                 # API on :8000, app on http://localhost:5173
```

Get a free NVIDIA API key at [build.nvidia.com](https://build.nvidia.com) and paste it into `.env`. Without a key, the app runs in template mode: the agents fill in built-in templates, so you can still try the whole flow. Setting `DEMO_MODE=true` replays saved AI answers instead. The Firecrawl, Bolna and Resend keys are optional; each feature switches itself off when its key is missing.

```bash
make test                # backend and frontend test suites
```

## Deploy

The production setup is Supabase (Mumbai) for the database, Render (Singapore) for the API via the included [`render.yaml`](render.yaml) Blueprint, and Vercel for the frontend via [`frontend/vercel.json`](frontend/vercel.json). The full walkthrough is in [docs/deploy.md](docs/deploy.md).

## Project structure

```
backend/app/
  agents/         one class per department, each with a docstring stating its inputs and outputs
  orchestrator/   CEO planning, the task runner, CompanyContext
  tools/          the 18 tools agents can call, plus the tool-calling loop
  rag/            chunking, embedding and pgvector retrieval
  llm/            NIM client, rate limiter, response cache
  api/            REST routes, the SSE Boardroom stream, auth
  services/       health score, scheme rules
frontend/src/
  pages/          Dashboard, Boardroom, Agents, Approvals, Documents, Pitch kit,
                  Schemes, Knowledge, Investor room, Ask, Calls, Sign in
  components/     StageTrack, MinutesEntry, ApprovalStamp, DocumentSheet, the 3D office
knowledge/        hand-checked source notes for RAG, each with its official link
docs/             design notes for each part of the system
```

## Documentation

- [Backend and agents](docs/backend.md)
- [Tools and official sources](docs/tools.md)
- [Boardroom](docs/boardroom.md)
- [Calls and email](docs/calls.md)
- [Sign-in](docs/auth.md)
- [UI design system](docs/ui.md)
- [Deployment](docs/deploy.md)

## Scope

OneFold gives guidance from official sources, not legal advice; founders should check key steps with a CA or lawyer. Persona and investor feedback is simulated and should be validated with real people. The app does not file anything with the government, take payments or generate video.

---

Built as a Prototype Lab project, B.E. Computer Science and Engineering, SKCET.

## Credits and licences

The Boardroom's 3D office (`frontend/src/components/boardroom/office/`) is original work. The people, furniture, room and props are built from simple shapes in code. No 3D models, textures or images were downloaded, so no third-party art licences apply. The libraries it uses:

| Library | Use | Licence |
|---|---|---|
| [three](https://github.com/mrdoob/three.js) 0.169 | 3D rendering | MIT |
| [@react-three/fiber](https://github.com/pmndrs/react-three-fiber) 8 | React renderer for three | MIT |
| [@react-three/drei](https://github.com/pmndrs/drei) 9 | Camera controls, HTML labels in the scene | MIT |

Fonts: Familjen Grotesk and Source Serif 4, both under the SIL Open Font License, via Fontsource.
