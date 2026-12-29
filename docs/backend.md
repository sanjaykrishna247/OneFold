# Backend and the full application

## What was built

A FastAPI backend that owns every company file, and a frontend that talks to it.

| Part | Where | What it does |
|---|---|---|
| Settings | `backend/app/config.py` | Reads `.env`. No key means template mode. |
| Database | `backend/app/db.py`, `models.py` | SQLite file at `storage/startupos.db`, all tables from CLAUDE.md section 6 |
| LLM client | `backend/app/llm/` | The only door to NVIDIA: cache, then rate limiter (30 a minute), then retry on 429 and 5xx |
| Prompts | `backend/app/prompts.py` | Reads the system prompts straight from `AGENT_PROMPTS.md` |
| Agents | `backend/app/agents/` | Strategy, Legal, Marketing, Pitch, Scheme matcher, Customer panel, Investor panel |
| Orchestrator | `backend/app/orchestrator/` | CEO planner, shared company context, and one queue that runs one job at a time |
| Search | `backend/app/rag/` | Splits `knowledge/*.md` into chunks; vector search with a key, word search without |
| Templates | `backend/app/fallback/` | Documents filled with the founder's details when there is no key |
| Rules | `backend/app/services/` | Health score, scheme rules, pitch-practice checks |

### Two modes

- **Template mode** (no key): every stage plays its Boardroom script and files template documents
  filled with the founder's own name, city, idea and budget. Legal answers quote the closest
  knowledge-base passage. Logos are drawn by the app.
- **AI mode** (key in `.env`): the CEO plans the stages, agents write each document from their
  prompt, remarks between agents use the reaction prompt, "Ask for changes" makes the agent rewrite,
  and FLUX draws logos. If NVIDIA fails, the Boardroom says why and the stage can be continued.

### How a stage runs

1. The founder presses Start. `POST /stages/{key}/run` puts a job on the queue.
2. The runner plays the stage's script one line at a time. A line either files a document or is a
   short remark. After each line it saves `stage.played`, so a restart loses nothing.
3. The Boardroom stream (`/boardroom/stream`) tells the page that something changed, and the page
   refreshes.
4. When every document of a finished stage is approved, the next stage opens.

## How to run it

```
make setup     # once: Python venv, packages, .env, tables
make dev       # backend on :8000, app on http://localhost:5173
make test      # backend and frontend tests
make ingest    # after editing knowledge/*.md (adds embeddings when a key is set)
```

## LLM endpoints the agents need

All three use the same key, `NVIDIA_API_KEY`, from https://build.nvidia.com.

| Purpose | Endpoint | Model (`.env`) | Called by |
|---|---|---|---|
| Chat | `POST https://integrate.api.nvidia.com/v1/chat/completions` | `LLM_MODEL` (default `meta/llama-3.3-70b-instruct`) | CEO, Strategy, Legal, Marketing, Pitch, Scheme matcher, Investor panel, persona generator, Ask |
| Fast chat | same endpoint | `LLM_MODEL_FAST` (default `meta/llama-3.1-8b-instruct`) | Boardroom reactions, persona answers |
| Embeddings | `POST https://integrate.api.nvidia.com/v1/embeddings` with `input_type` `passage` or `query` | `EMBED_MODEL` (default `nvidia/nv-embedqa-e5-v5`) | `make ingest`, and every Legal or Scheme search |
| Images | `POST https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell` | `IMAGE_URL` | Generate 3 logos |

Calls per action, with a key: CEO plan 1; Idea 2 or 3; Validate 3 to 4 (personas once); Register 3;
Comply 1; Launch 5; Grow 3; each Ask question 1 or 2; each persona question 5; each practice session
7; each set of logos 3. Every reply is cached, so `DEMO_MODE=true` replays a rehearsed demo with no calls.

Check the model IDs on build.nvidia.com before the first run; they change.

## Not done yet

- Postgres and pgvector: SQLite is used for now. Vectors are stored as JSON and compared in Python,
  which is fine for this knowledge base. Switching is a change to `DATABASE_URL` plus a vector column.
- Alembic migrations: tables are created at start-up (`make migrate`).
- The knowledge files hold general guidance only. Each has a `TODO` to paste the official text and
  fill `verified_on`. Until then every source chip says "Not checked yet".
- Grow ends with the investor review; the pitch revision step from CLAUDE.md section 7 is not wired.
