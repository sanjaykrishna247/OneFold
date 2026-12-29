# BUILD_PROMPTS.md — paste these into Claude Code, one at a time

Put `CLAUDE.md`, `AGENT_PROMPTS.md` and this file in the project root first.
Start each phase in Claude Code with the prompt below. Test, commit, then move to the next.

---

## What you do yourself (once, about 5 minutes)

1. Install Claude Code if you have not: `npm install -g @anthropic-ai/claude-code`
   (needs Node; if `npm` is missing, install Homebrew first, then `brew install node`).
2. Make a folder `startupos/`, put the 3 files in it, open Terminal there, run `claude`.
3. Get a free NVIDIA API key at build.nvidia.com (you paste it into `.env` yourself when told).

Claude Code does everything else: installs Postgres, pgvector, Python, Node packages, creates the
database, writes `.env`, builds and tests the app. When it asks permission to run a command, read it
and approve. If Homebrew is missing, it will tell you the one command to run (it needs your password).

---

## Kickoff prompt (paste first)

```
Read CLAUDE.md, AGENT_PROMPTS.md and BUILD_PROMPTS.md fully before doing anything.

We are building StartupOS, a multi-agent AI platform that helps first-time Indian founders go from
idea to a registered, compliant, marketed startup. It is my Prototype Lab project, so the code must be
clean, explainable and demo-reliable.

My machine: macOS, no Docker. You set up the whole environment yourself as described in
CLAUDE.md section 0 (Homebrew Postgres + pgvector, Python 3.11 venv, Node, .env). I will paste my
NVIDIA API key into .env myself when you tell me.

Hard constraints:
- Only the NVIDIA API Catalog free tier (chat, embeddings, FLUX image). No paid APIs.
- Every LLM call goes through llm/nim_client.py with cache → rate limiter (30 rpm) → retry.
- Custom orchestrator, no LangChain/LangGraph.
- UI follows section 9 of CLAUDE.md ("The Company File" design system) exactly.

Start with Phase 0 only. Show me your plan in under 15 lines, then do it. Run the setup script,
fix anything that fails, and show me the ✓ / ✗ verification output. Then stop and wait.
```

---

## Phase 0 — Environment setup (macOS, Claude Code runs it)

```
Phase 0: environment.
- Create scripts/setup_mac.sh exactly as CLAUDE.md section 0 describes (idempotent, ✓/✗ output,
  Apple Silicon and Intel paths). Create backend/requirements.txt, frontend/package.json skeleton,
  .env.example, .gitignore (.env, .venv, node_modules, storage/), and a Makefile with
  setup / migrate / dev / test targets (make setup runs the script).
- Run make setup. If any step fails, diagnose and fix it, then run again until all checks pass
  (except the NVIDIA key, which I add myself).
- Tell me exactly when to paste my NVIDIA key into .env, then re-run the verify step to ping NVIDIA.
- Write docs/phase-0.md: what got installed and how to start the app next time.
```

---

## Phase 1 — Foundation

```
Phase 1: foundation.
- Postgres is already running locally from Phase 0 (no Docker). Use DATABASE_URL from .env.
- backend: FastAPI app, config.py (pydantic-settings reading .env), async SQLAlchemy, Alembic,
  all tables from CLAUDE.md section 6 (embedding column dimension from scripts/probe_embed_dim.py;
  make the probe script first and tell me to run it).
- llm/nim_client.py with three methods: chat(messages, model, max_tokens), embed(texts, input_type),
  image(prompt, seed). Include rate_limiter.py (async token bucket), cache.py (llm_cache table),
  tenacity retry on 429/5xx with exponential backoff and a user-friendly error type.
  DEMO_MODE=true must serve only cached responses.
- frontend: Vite + React + TS + Tailwind, tokens.css from CLAUDE.md section 9, Google Fonts
  (Familjen Grotesk, Source Serif 4), app shell with sidebar + StageTrack (static data).
- Makefile: make dev, make test, make migrate.
- Tests: nim_client with mocked HTTP (cache hit, 429 retry, demo mode).
```

## Phase 2 — Knowledge base + RAG

```
Phase 2: RAG.
- knowledge/ folder: create the markdown files listed in CLAUDE.md with a front-matter header
  (title, source_url, verified_on) and placeholder sections. Do NOT invent legal facts: leave
  "TODO: paste from official source" where content is needed, and list the official portals I
  must copy from.
- scripts/ingest_knowledge.py: split by heading (~500 tokens, 80 overlap), embed with
  input_type="passage", upsert into knowledge_chunks.
- rag/retriever.py: embed query with input_type="query", top-k cosine search, optional filter by
  source_file prefix (e.g. "schemes/").
- POST /api/companies/{id}/chat endpoint using the "Ask anything" prompt; map cites → source links;
  drop cites not in the retrieved set.
- Ask page in the UI with SourceChip components under the answer.
- Tests: chunking, citation filtering.
```

## Phase 3 — Core agents + orchestrator

```
Phase 3: agents.
- agents/base.py (BaseAgent from CLAUDE.md section 7), prompts loader that reads AGENT_PROMPTS.md
  blocks, Pydantic schemas for every agent output.
- orchestrator: context.py (CompanyContext + for_agent()), ceo.py, runner.py (single async queue,
  one task at a time, writes agent_messages, handles failures visibly).
- Agents: CEO, Strategy, Compliance (RAG), Marketing.
- Endpoints: POST /api/companies (onboarding → CEO roadmap), POST stages/{key}/run,
  GET outputs, approve / reject (re-run with founder_note) / edit (new version).
- Stage unlocking rules + health_score.py.
- Tests: JSON validation retry, stage unlock, health score maths.
```

## Phase 4 — Workflow UI

```
Phase 4: the founder's screens, following CLAUDE.md section 9 exactly.
- Onboarding (idea, sector tech/food, city, state, team size, budget) → shows CEO welcome note.
- Dashboard: StageTrack, HealthGauge (four segments), pending approvals, next action.
- DocumentSheet with Why / How / Output tabs, serif document text, SourceChips, the Compliance
  disclaimer, and actions: Approve, Edit, Ask for changes.
- ApprovalStamp: violet rubber-stamp animation on approve (reduced-motion fallback).
- Approvals and Documents pages.
- Empty and error states written per the copy rules.
- Check: 375px mobile layout, keyboard focus, AA contrast. Take screenshots and critique them.
```

## Phase 5 — Boardroom + Customer personas

```
Phase 5: Boardroom and customer agents.
- SSE endpoint streaming agent_messages; handoff reactions (prompt 10) between agents, max one each.
- Boardroom page as a minutes book: MinutesEntry with timestamp + agent seal in the left margin,
  serif text, flag entries with a --flag left rule, founder can post a message or pause the run.
- Customer panel: persona generator (prompt 6) after Strategy is approved; ask-the-panel endpoint
  (prompt 7) using LLM_MODEL_FAST; ad test during the launch stage; feedback passed to Marketing.
- PersonaCard UI with the simulated-feedback disclaimer.
```

## Phase 6 — Scheme Matcher + Health score polish

```
Phase 6: schemes.
- schemes table seeded from knowledge/schemes/*.md (front-matter + eligibility notes).
- Scheme Matcher agent (prompt 9, RAG on schemes/ only, must cite).
- Schemes page: status (likely eligible / check eligibility / not eligible), why, benefits from
  sources, next step, source link + verified date. Use --brass only here.
```

## Phase 7 — Pitch Kit, images, Investor room

```
Phase 7: pitch.
- Pitch agent (prompt 5) → Pitch Kit page: slide list with headline/bullets/notes/why, elevator
  pitch, one-pager, report outline, deck_tool_prompt with a Copy button, palette + fonts.
- Image generation: POST /api/companies/{id}/images {kind} uses the agent's image prompt + random
  seed → FLUX.1-schnell → saved file; ImageTray shows 3 logos side by side with Regenerate and
  Choose; chosen images appear on the Pitch Kit and are referenced in deck_tool_prompt.
- Investor room: session of 6 questions rotating investors (prompt 8 ask mode), founder types
  answers, then score mode → scores, verdict, strengths, fixes; "Improve my pitch" re-runs the
  Pitch agent with feedback_for_pitch_agent.
```

## Phase 8 — Demo hardening

```
Phase 8: make the demo unbreakable.
- scripts/seed_demo.py: runs the full "Organic millet snacks brand in Coimbatore" flow once and
  fills llm_cache + images; DEMO_MODE=true replays it with zero API calls.
- Global error toasts in plain language; retry buttons on failed tasks.
- Loading states that show which agent is working.
- One Playwright smoke test of the whole demo path.
- README: setup in 5 commands, architecture diagram, demo script, limits.
```

## Phase 9 — Accuracy evaluation (after the build)

```
Phase 9: evaluation.
- scripts/eval_accuracy.py reads eval/questions.csv (question, expected_answer, source_url),
  runs the Ask endpoint, and writes eval/results.csv plus a summary (matched / total).
  Matching: ask LLM_MODEL to judge "same meaning: yes/no" and also print both answers so I can
  review by hand. Never report a number I have not reviewed.
```
