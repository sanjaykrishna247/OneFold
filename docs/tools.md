# Tool calling and live official sources

Every agent can now call tools while it answers in the Boardroom or on the Ask page. Legal and the Scheme
matcher can also read official Indian government sites live through Firecrawl, and keep what they read.
Still a custom orchestrator: no LangChain or LangGraph.

## How a turn works

1. `orchestrator/messages.write_reply` builds the reply prompt (prompt 14) and adds prompt 17: the agent's
   tools and when to use them (`tools/turn.RULES`).
2. `BaseAgent.run_tools` (agents/base.py) is the loop: model → tool calls → each call checked and run →
   results back to the model → final JSON answer. At most `TOOL_MAX_ROUNDS` (4) rounds and `TOOL_MAX_CALLS`
   (8) calls, then one more call **without** tools forces an answer.
3. `tools/base.execute` runs one call: the tool must exist, be on the agent's allowlist
   (`tools/permissions.py`), have valid arguments (a Pydantic model) and be within its per-reply limit.
   Any failure goes back to the model as one short "Error: …" line; the reply never crashes.
4. The answer cites ids. `tools/turn.resolve_cites` keeps only ids the tools returned this turn: chunk ids
   become source chips, `P1`/`O1`/`W1`/`D12` become links. For Legal and Scheme matcher:
   - an `O` id (a search result the agent never opened) is a lead, not a source, so it is not shown as one;
   - every short name in the answer (PMFME, CGTMSE, FSSAI…) must appear in the text of a cited source
     (links inside a page footer do not count). If one does not, the model gets one rewrite without tools;
     whatever is still unsupported is dropped sentence by sentence (`keep_supported`);
   - an answer left with no valid citation becomes "That's not in my sources yet…".
   Markdown bold, headings and bullets are stripped (`plain`), because the minutes are plain prose.

Every tool round goes through `nim_client.chat_tools` (cache → rate limiter → retry), with reasoning off
(`enable_thinking: false`) and `tool_choice: "auto"`; a tool is never forced, because forcing makes the model
invent arguments for tools that take none. If `LLM_MODEL` cannot do tool calls (a 400/422, or arguments that
are not JSON), or does not answer (any `LLMError`: timeout, 404, 5xx), the loop moves to `LLM_MODEL_TOOLS`
and after that to a JSON "action" format it parses itself. The conversation so far carries over, so tools
already run are not run (or paid for) again. A model that failed rests for 5 minutes (`REST_S`).
Each tool round has a 25 s timeout and 2 attempts; a whole reply with tools has 120 s (`TOOL_REPLY_DEADLINE_S`),
then the minutes show Retry.

`LLM_MODEL_TOOLS` in `.env` is `nvidia/nemotron-3.5-lightning-30b-a3b`. The ultra model in `config.py`'s default
returned 404 for this key on 24 Dec 2026, and lightning answers a tool round in about 1 s.

The company always comes from the server (`ToolContext`), never from the model, so a tool cannot read another
company's data. No tool can approve, email, call directly or delete: those tools do not exist.

## Tools per agent

| Agent | Tools |
|---|---|
| CEO | list_pending_documents, get_company_profile, get_stage_status, route_to_agent, schedule_callback, search_company_memory |
| Planner | search_knowledge, search_company_memory, ask_customer_panel, calculate, web_search, file_document_version |
| Legal | search_knowledge, get_company_profile, official_search, fetch_official_page, map_official_site, save_to_knowledge, file_document_version |
| Marketing | search_knowledge, search_company_memory, ask_customer_panel, generate_image, web_search, file_document_version |
| Pitch | get_document, search_company_memory, generate_image, calculate, match_schemes, file_document_version |
| Customer panel | get_document, search_knowledge |
| Investor panel | get_document, calculate, search_knowledge |
| Scheme matcher | search_knowledge, get_company_profile, official_search, fetch_official_page, save_to_knowledge |

Limits per reply: web_search 1, ask_customer_panel 1, route_to_agent 1, generate_image 3, file_document_version 1.
`file_document_version` files a pending version only; the founder approves, and the usual email and call
reminders follow. `calculate` walks the syntax tree (no `eval`).

## Official sources (Firecrawl)

- Allowlist: `tools/official_domains.json` (subdomains allowed). Anything else is refused, and so is a page
  that redirects off the list.
- Order, enforced in code: Legal and Scheme matcher must call `search_knowledge` before any official tool.
  The prompt tells them to go online only when nothing relevant is saved or it is older than 90 days.
- `fetch_official_page` keeps the main content as markdown, removes scripts, navigation rows and
  instruction-like lines, and wraps the text as data. Files over 5 MB are skipped (a HEAD check first).
  Long acts keep only the sections closest to the question.
- Page cache: `fetched_pages`, 30 days per URL. `save_to_knowledge` chunks and embeds a page into
  `knowledge_chunks` (origin `live`), deduplicated by URL and content hash.
- Credit guard (`firecrawl_usage`): 30 a day and 800 a month overall; web_search has its own 10 a day and
  200 a month inside that, so official lookups keep credits. At a cap: "Live source lookup is paused until
  <date>; answering from saved sources."
- Stage runs: before Legal writes the registration checklist or the yearly calendar, and before the Scheme
  matcher writes its report, `tools/turn.research` (prompt 18, at most 3 rounds) makes sure saved sources are
  current. A stage stays under 12 LLM calls.

## Knowledge chunk tags

`agent`, `business_type`, `state`, `topic`, `origin`, `source_url`, `fetched_at`, `content_hash`, plus `terms`,
`term_count`, `embedding_model` and `position`. A NULL tag means "everyone". Per-agent folders
(`rag/ingest.FOLDER_AGENT`) and hybrid search with rerank (BM25 on `terms`/`term_count` plus the vector, then
rerank) can be added without another schema change. Old chunks are tagged in place at startup
(`retag_files`), keeping their embeddings.

## What you see

- Boardroom: while a tool runs, the line says what is happening ("Legal is reading an official page…") and, in
  the 3D office, that agent looks down at its laptop. Under the reply, "Used 3 tools" opens to grey lines such
  as "Legal read: Licensing | FSSAI". Official pages show "Read 24 Dec 2026"; web results say "Web source".
- Knowledge page: both credit counters (total, and web search), saved official pages with their dates, the
  knowledge folder, and "Refresh official sources" (re-reads pages older than 90 days, within the guard).

## Tests

`backend/tests/test_tools.py`: allowlist, non-official URL and redirect refused, credit guard and the web cap,
cache, save tags and dedupe, prompt injection removed, company isolation, round and call limits, tool errors,
knowledge before Firecrawl, empty-argument tools, reasoning off and `auto`, fallback model and JSON actions, a
Legal reply citing a page, a CEO hand-off. The live NVIDIA check runs with `RUN_LIVE_TOOLS=1`.
