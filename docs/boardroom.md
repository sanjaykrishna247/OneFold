# Boardroom: messages and founder notes

## What it is
The Boardroom page opens on a 3D office (see "The office view" below), or a flat table seen from above in Simple view. The founder chairs it, and the seven department heads sit around it.
Under the table is the minutes book. A pad at the bottom has two modes:

- **Message**: this mode is selected on every load. It asks one department something, or asks it to change one of its documents.
- **Add note**: this mode saves something the whole team must remember, such as a budget, a deadline or a decision. No agent replies to a note.

## How a message is answered (`orchestrator/routing.py`, `orchestrator/messages.py`)
1. **@mention:** a chip in the pad, or "@Marketing" typed in the text. If several departments are named, the first one answers and the others are listed as "also mentioned". "@CEO ask marketing …" hands the message to Marketing.
2. **Plain words:** "ask marketing …", "legal: …", "tell the pitch agent …". Aliases work too: mktg, legal, investors, customers.
3. **Nobody named:** the CEO picks the department with one small LLM call (prompt 15). If the CEO's reply is unreadable, the CEO answers itself.

Some messages get a fixed answer with no LLM call:
- An unknown name: "There's no Finance agent yet."
- A mention with nothing after it: "What should I ask Marketing?"

The reply is written in the runner's queue, behind any stage that is running:
- A "thinking" line is saved first. The reply replaces it in place, so a refreshed page still shows the reply when it arrives.
- The reply uses the company profile, the founder notes, the approved documents and the last 10 minutes (prompt 14), and is at most 150 words.
- Compliance and Schemes answer only from retrieved sources, with citations. With no matching source they say "That's not in my sources yet."

**Change requests** ("rewrite", "make it …") file a **new pending version** as a new row:
- The approved version stays approved until the new one is approved.
- If several documents could match, the agent asks which one.
- If the document belongs to a later stage, the agent explains that and creates nothing.
- The new version goes through the normal email and call flow.

A reply never approves anything, and never sends an email or places a call.

## Notes (`services/founder_notes.py`)
The rules run in this order. The LLM (prompt 16) is used only when a rule cannot decide.

1. Passwords, OTPs, card or bank numbers, Aadhaar and PAN are blocked.
2. A note that looks like a question asks "Send as a message instead?"
3. At most 20 active notes are kept.
4. A near-duplicate note asks "Save anyway?"
5. A note with the same subject but a different number as an older note replaces the older one.
6. The tag (Fact, Constraint, Preference, Decision) comes from keywords.

Active notes go into every document agent's prompt, newest first, up to about 1500 characters. They shape future work and new versions only; documents already approved stay as they are.

Editing or deleting a note is recorded in the minutes.

## API
- `POST /api/companies/{id}/messages` with `{text, mentions, idempotency_key}`
- `GET /api/companies/{id}/messages`
- `POST /api/messages/{id}/retry?company_id=`
- `POST /api/messages/{id}/save-as-note?company_id=`
- `GET /api/companies/{id}/notes`
- `POST /api/companies/{id}/notes` with `{text, force}`
- `PATCH /api/notes/{id}?company_id=`
- `DELETE /api/notes/{id}?company_id=`

Every note and message route checks that the item belongs to that `company_id`.

## The office view (`components/boardroom/OfficeStage.tsx`, `components/boardroom/office/`)
A small 3D office built with three.js, @react-three/fiber and @react-three/drei. Every figure and piece of furniture is made from simple shapes in code; there are no model files.

- **Loading:** the 3D code is its own bundle, loaded only on this page. A skeleton shows while it loads, and the minutes and pad work at once.
- **The view:** first person, standing just behind the founder's chair at the head of the table. The CEO and Marketing sit on your right, Strategy and Compliance on your left, and Pitch faces you from the far end by the easel. Guest seating runs along the side walls, facing the table: the customer panel on a sofa against the window wall on your left, and the investor panel in three armchairs against the right wall, each group with a low coffee table. Soft contact shadows sit under the furniture and people. Both face you, and their names stay on show as chips you can click. Drag to turn your head, and pinch or hold Ctrl or ⌘ and scroll to zoom. Reset view looks straight down the table again.
- **The room:** four walls, a ceiling with light panels and a pendant over the table, a walnut slat wall with the company name lit above a wall-mounted screen and a media console, a long window with curtains, a bookshelf, prints and plants. The window's sky follows the founder's clock. The screen is drawn from the company's stage, progress through the six stages and the health score, and the wall clock shows the real time.
- **What the meeting looks like** (`lib/office.ts`, the same data as the minutes):
  - A department writing a reply or running a stage has a "…" bubble and looks down at its laptop.
  - A reply that arrives while you watch makes that department sit up, gesture and talk, with its first 12 words in a bubble. The others turn their heads and shoulders toward it.
  - When you send a message, you lean in and the department you named looks at you.
  - Every spoken line has someone it is said to (`addressee` in `lib/office.ts`). A reply is said to you, so the
    department turns its head and shoulders toward your chair. A stage line that opens by naming a colleague
    ("Marketing, please hold the organic claim") is said to that colleague, who turns back to listen.
  - Hand-offs: "@CEO ask marketing …", "@Marketing ask legal …" or "@Marketing ask @Legal …" route to the department
    asked (`routing.route`, with `handoff_from` set). In the room, the first department turns to the second and puts
    the question in spoken words ("Compliance, can you tell us whether …?"); the answer waits until it has finished,
    then the second department turns to you and answers.
  - Your own view turns a little (at most 0.32 rad) toward whoever has the floor, and back when they finish.
    Reduced motion keeps the view still.
  - The minutes keep "… is preparing an answer" up for at least 1.8 s, even when the reply is instant (`lib/thinking.ts`).
  - Replies use `LLM_MODEL_FAST`. A reply that has not come back in 60 s (`REPLY_DEADLINE_S`) stops with
    "NVIDIA's free tier is slow right now…" and a Retry; the page retries once by itself after 20 s. After 12 s the
    thinking line says it is waiting on NVIDIA's free tier, with the seconds so far.
  - Documents waiting for you lie on the table in front of you, with a rust count. Click them to read and decide.
  - Approving a document brings down a stamp, the sheet slides into the tray, and you nod.
  - The CEO, Marketing and Pitch type on their laptops, and Strategy writes on a notepad with a pen.
  - While someone speaks, the others give small nods. After you approve a document everyone smiles for a few seconds; when Compliance raises a warning, faces turn concerned.
  - In the Launch and Grow stages, Pitch stands beside the screen and the screen shows Pitch's slides, changing every 7 seconds.
  - Otherwise the screen takes turns between the stage dashboard and the newest document waiting for you; a line about a waiting document puts it on the screen at once.
  - At the bottom of the view you hold an open notebook listing the documents waiting for you, and a pen.
  - During a live call, the CEO holds a phone to the ear.
  - A saved note is stuck to the edge of the screen for a few seconds.
- **Interaction:** click a person to ask them (Message mode with that department chosen). Use "Leave a note" in the list below to write as yourself. Hovering shows a rust outline and a name tag.
- **Keyboard and screen readers:** a hidden list of "Ask …" buttons mirrors the room and appears along the bottom of the scene when focused. The scene's description says who is speaking and what waits.
- **Speed:**
  - The scene draws only when something changes: 30 frames a second while people idle, 60 during a gesture or the stamp.
  - It draws nothing when the tab is hidden or the scene is scrolled away.
  - Sharpness is capped at 1.5x, and the shadow map is redrawn every other frame.
- **Fallbacks:**
  - Simple view is one click away, and the choice is kept on this device.
  - Without WebGL, or below 900px wide, the flat table shows instead.
  - With reduced motion, the office shows but nothing idles and changes happen at once.

## How to demo it
1. Open a file and go to Boardroom.
2. Click Marketing (purple top, yellow scarf) in the office and type "give me three tagline ideas". Watch Marketing answer while the others turn to look.
3. Switch to Add note and save "Budget is ₹2 lakh". Then save "Our budget is now 5 lakh" and watch it replace the first note.
4. With an NVIDIA key, approve the Lean canvas, then send "@Strategy rewrite the lean canvas for pharmacies". Version 2 is filed and waits in Approvals.
