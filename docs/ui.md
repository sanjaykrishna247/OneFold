# The founder's screens

## What was built

The complete React interface from CLAUDE.md section 9, "The Company File". It runs in the browser on its
own. No backend, database or NVIDIA key is needed yet.

| Screen | What works |
|---|---|
| Onboarding | Food or tech, with a file cover that fills in as the founder types |
| Dashboard | Next decision, health gauge, to-do list from approved documents, stages, minutes |
| Boardroom | Entries arrive one by one; pause, filter by department, add a note |
| Documents | Search, filter by stage, download all |
| Document sheet | Approve, edit (add and remove lines), pin a change request, tick steps, bring back old versions, download, print |
| Pitch kit | Ten slides, full-screen presenting, three drawn logos at a time, copy and download |
| Schemes | Matches that depend on the founder's state and team |
| Investor room | Six questions scored on length, numbers and evidence, with a history |
| Ask | Legal questions with sources, or five personas who answer by topic |

## How it works

- Pages read data through `src/api/hooks.ts`, which calls the backend through `src/api/client.ts`.
  See `docs/backend.md` for the server side.
- The open company's id is kept in the browser; the file itself is on the server.
- The Boardroom stream refreshes every screen when anything changes.
- One palette, Stone, lives in `src/styles/tokens.css`.

## How to demo it

```
make dev
```

1. Open http://localhost:5173 and choose "Look at a sample file first".
2. Press "Read and decide", then "Approve". The stamp lands and the file moves to Comply.
3. Start Comply and watch the Boardroom.
4. Approve through Launch, generate logos, then press "Present full screen".
5. Answer the investor questions and improve the weakest one.

## Template mode and AI mode

Without an NVIDIA key, documents are templates filled with the founder's details. With a key, the
agents write them. `docs/backend.md` lists what changes and which endpoints are called.
