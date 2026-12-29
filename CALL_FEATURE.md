# CALL_FEATURE.md — "CEO calls you" (approval reminder calls)

Add this file to the project root next to CLAUDE.md. It is a self-contained spec for one feature.
Follow CLAUDE.md rules (NVIDIA free tier for LLM work, design system in section 9, one LLM wrapper).

---

## 1. The idea

When a founder leaves an output waiting for approval for **5 minutes**, the **CEO agent calls them**.
The briefing is built from the database at the moment of the call:

1. **Where the company stands:** stage and health score
2. **The waiting document** (the oldest one) in **5 to 8 short points** (max ~12 words each) taken from
   its own content: what it is, why it matters, the key decisions, the main steps
3. **"Plus N more waiting in the app"** when several documents wait
4. Always ends with: **"For a clearer view, open the document in the app, or in the email I sent you."**
   ("open it in the app" when no email was sent)

The founder can talk back: "approve it", "explain more", "call me in 10 minutes".

**Approve by voice (changed, Dec 2026).** When the founder says "approve" for a specific document, the agent
reads it back: "You want to approve <title>, correct?" If the founder's next words are a clear yes, the
document is approved in the app after the call, from the transcript, with no extra tap. The stamp lands, the
health score updates, the Boardroom records "Approved by voice on the call" with the founder's exact words, and
an **Undo** button stays for 10 minutes. If the request is unclear (no read-back, or no clear yes), the app shows
the confirm card instead: "On the call you asked to approve *Registration checklist*. Confirm?"

Two ways to call, chosen in `.env` and in the UI:

| Mode | What happens | Cost |
|---|---|---|
| `browser` | In-app call screen rings; browser speaks the briefing; founder replies by voice or buttons | Free |
| `bolna` | Bolna's voice AI places a **real phone call** to the founder's mobile and talks live | Bolna credits |

Plus a **"Simulate call" button** that triggers the whole flow immediately (skips the 5-minute wait),
so it can be tested and demoed any time.

---

## 2. Flow

```
                ┌──────────── every 30 s ─────────────┐
                │ watchdog: outputs pending > N min?  │
                │ + calls enabled + not in cooldown   │
                └───────────────┬─────────────────────┘
       "Simulate call" button ──┤  (skips the wait, same pipeline)
                                ▼
                  build_briefing(company)   ← DB facts (deterministic)
                                ▼
                  CEO briefing LLM (NVIDIA) → short script + variables
                                ▼
                 VoiceCaller.start_call(mode)
          ┌─────────────────────┴──────────────────────┐
          ▼                                            ▼
   BrowserCall (free)                           BolnaCall (real phone)
   SSE "incoming_call" → ring screen            POST https://api.bolna.ai/call
   speechSynthesis speaks script                 { agent_id, recipient_phone_number,
   SpeechRecognition / buttons for reply           user_data: {briefing variables} }
          │                                            │ poll GET /executions/{id} every 5 s
          ▼                                            ▼ until a final status
                  transcript saved in call_logs
                                ▼
            intent extractor LLM (NVIDIA) → approve / explain / snooze / none
                                ▼
       UI: "Confirm what you asked on the call" card + entry in the Boardroom
```

---

## 3. Bolna API (checked against Bolna docs, Dec 2026)

- **Place call:** `POST https://api.bolna.ai/call`
  Headers: `Authorization: Bearer $BOLNA_API_KEY`, `Content-Type: application/json`
  Body:
  ```json
  {
    "agent_id": "<BOLNA_AGENT_ID>",
    "recipient_phone_number": "+91XXXXXXXXXX",
    "user_data": {
      "founder_name": "Sanjay",
      "company_name": "Organic Millet Co.",
      "stage": "Register",
      "health_score": "62",
      "pending_items": "Registration checklist, waiting 7 minutes",
      "next_steps": "Approve the checklist; then the Comply stage opens",
      "how_to": "Open Approvals, read the company type reasons, tap Approve"
    }
  }
  ```
  `from_phone_number` is optional; omit it to use Bolna's default number.
  Response: `{ "message": "...", "status": "queued", "execution_id": "..." }`
- **Result:** `GET https://api.bolna.ai/executions/{execution_id}` (same header)
  - Intermediate: `queued`, `initiated`, `ringing`, `in-progress`, `call-disconnected`
  - Final: `completed`, `no-answer`, `busy`, `failed`, `canceled`, `stopped`, `error`, `balance-low`
  - **Do not stop at `call-disconnected`**: data is incomplete until `completed`.
  - Useful fields: `transcript`, `conversation_duration`, `total_cost`, `cost_breakdown`,
    `telephony_data.recording_url`, `termination_reason`, `extracted_data`.
- **Polling, not webhooks.** Webhooks need a public HTTPS URL; the app runs on localhost.
  Poll every 5 s, give up after 5 minutes, mark `timeout`.
- Variable names in `user_data` must match the variables written in the agent prompt.
  Verify the placeholder syntax in Bolna's prompt editor (type `{` to see the variable picker,
  and test values in "Prompt variables for testing") before the first real call.

---

## 4. One-time Bolna setup (the student does this in the dashboard)

1. platform.bolna.ai → create agent "StartupOS CEO".
2. Voice: English (India). Optional: allow Tamil if the founder speaks Tamil.
3. Welcome message: `Hi {founder_name}, this is your CEO agent from StartupOS. Do you have a minute?`
4. Agent prompt (paste):

```
You are the CEO agent of StartupOS, an AI team that helps a first-time Indian founder build
their company. You are calling {founder_name}, founder of {company_name}, because an approval
has been waiting.

Facts for this call (use only these, never invent others):
- Current stage: {stage}
- Company health score: {health_score} out of 100
- Waiting for approval: {pending_items}
- Next steps: {next_steps}
- How to do it: {how_to}

How to run the call:
1. Give a briefing in under 45 seconds: where they stand, what is waiting, what comes next,
   and one tip on how to do it. Speak in short, friendly sentences.
2. Ask: "Do you want to approve it, hear more about something, or should I call you later?"
3. If they ask a question about a step, answer briefly using only the facts above.
   If the answer is not in the facts, say it is in the app under Approvals.
4. If they want to approve something, say: "Noted. I'll put a confirm button in the app,
   tap it to approve." You never approve anything yourself.
5. If they want a call later, ask when, confirm it, and end politely.
6. Keep the whole call under 2 minutes. End with: "Thanks, talk soon."
Never ask for passwords, OTPs, bank or card details. You are an AI assistant; say so if asked.
```

5. Copy the agent ID. Put keys in `.env` only (never in code, git or chat):

```
VOICE_PROVIDER=browser          # browser | bolna
BOLNA_API_KEY=                  # from platform.bolna.ai
BOLNA_AGENT_ID=
CALL_AFTER_MINUTES=5            # demo: 1
CALL_COOLDOWN_MINUTES=30
CALL_QUIET_HOURS=21:30-08:00    # no calls in this window
```

---

## 5. Backend (FastAPI)

### Tables (Alembic migration)
- `call_settings`: company_id, phone_e164, opted_in (bool), provider (`browser`/`bolna`),
  quiet_hours, paused_until, updated_at
- `call_logs`: id, company_id, trigger (`watchdog`/`simulate`), provider, status, execution_id,
  briefing_json, script_text, transcript, duration_s, cost, recording_url, intent_json,
  intent_status (`pending_confirm`/`confirmed`/`dismissed`/`none`), created_at, ended_at

### Files
```
backend/app/voice/
  base.py            VoiceCaller protocol: start_call(company, briefing) -> CallLog
  browser_call.py    emits SSE "incoming_call" with script; receives reply via API
  bolna_call.py      POST /call, poll /executions, map statuses, save transcript/cost/recording
  briefing.py        build_briefing(company) from DB; calls CEO briefing prompt
  intent.py          transcript -> intent JSON via NVIDIA LLM
backend/app/services/call_watchdog.py   asyncio loop started on app startup
backend/app/api/calls.py                routes below
```

### Watchdog rules (`call_watchdog.py`)
- Every 30 s: for each company with `opted_in` and no active call:
  oldest `outputs.approval = 'pending'` older than `CALL_AFTER_MINUTES` →
  skip if inside quiet hours, `paused_until` in future, or a call in the last `CALL_COOLDOWN_MINUTES`.
- One call at a time per company. Never more than 1 per cooldown window.
- If a Bolna call ends `no-answer`/`busy`/`failed`/`balance-low` → fall back to a browser call
  and record both in `call_logs`.
- Only companies with a mobile number on file (from onboarding or Call settings) and opt-in are called.
  Files opened before contact details existed have none: no calls, no emails, no backfill.
- **No call for approved documents.** Before any call (watchdog, simulate, call back) the waiting documents
  are read again; with none waiting there is no call. Approving a document in the app cancels a call about it
  that is still ringing (in-app) or queued (Bolna `POST /call/{execution_id}/stop`; Bolna cannot stop a call
  already in progress, so that one goes on and later briefings leave the document out), and drops a pending
  "call me back" about it.

### Routes
```
GET   /api/companies/{id}/call-settings
PUT   /api/companies/{id}/call-settings        {phone_e164, opted_in, provider, quiet_hours}
POST  /api/companies/{id}/calls/simulate       {provider?: "browser"|"bolna"}  ← Simulate call button
GET   /api/companies/{id}/calls                list call_logs
GET   /api/calls/{call_id}                     status + transcript (UI polls while live)
POST  /api/calls/{call_id}/browser-reply       {text}  (browser mode: founder's spoken/typed reply)
POST  /api/calls/{call_id}/end
POST  /api/calls/{call_id}/intent/confirm      performs the action (approve output / snooze)
POST  /api/calls/{call_id}/intent/dismiss
POST  /api/companies/{id}/calls/pause          {minutes}   ("Don't call today" = until midnight)
```
`simulate` validates: settings exist, phone set and opted in for `bolna`, key + agent id present.
Errors are plain language: "Add your phone number in Call settings first."

### LLM prompts (add to AGENT_PROMPTS.md, NVIDIA via nim_client)

**CEO call briefing**
```
<<<SYSTEM
You write a phone briefing for the founder from the CEO agent of StartupOS.
Use ONLY these facts:
{briefing_facts_json}

Return JSON:
{"pending_items": "one short line", "next_steps": "one short line", "how_to": "one short line",
 "script": "spoken briefing, max 90 words, friendly, ends with: Do you want to approve it, hear
 more, or should I call you later?"}
No new facts, no numbers that are not in the facts.
SYSTEM>>>
```

**Call intent extractor**
```
<<<SYSTEM
Read this call transcript between the CEO agent and the founder.
Pending outputs (id: title): {pending_list}
Transcript:
{transcript}

Return JSON:
{"intent": "approve|explain|snooze|none",
 "output_id": "id from the list or null",
 "snooze_minutes": number or null,
 "question": "what they asked, or null",
 "evidence": "the founder's exact words that show this intent"}
If unsure, return "none". Never guess an output_id that is not in the list.
SYSTEM>>>
```
A voice approval is decided by fixed rules, not by the model: the agent's read-back line names the document
and the founder's next line is a clear yes → approved after the call (`intent_status = voice_approved`,
`POST /api/calls/{id}/undo` for 10 minutes). Any other approve intent → `intent_status = pending_confirm`,
approved only by `/intent/confirm`. The briefing itself is no longer written by the model (see section 5b).

---

## 5b. Briefing, email and contact details (added Dec 2026)

**Briefing (`voice/briefing.py`, `voice/points.py`).** Built from the database at call time, never cached or
written by the model. For Bolna, `user_data` carries the seven variables above plus **`document_points`**
(numbered list); the closing line is the last sentence of `how_to`. Add to the Bolna agent prompt:
"Read {{document_points}} as short spoken points, then end the briefing with the last sentence of {{how_to}}.
To approve, first read back: You want to approve <title>, correct? Approve only after a clear yes."

**Email (`services/email.py`, Resend).** `RESEND_API_KEY` and `RESEND_FROM` come from `.env`; the key is never
logged. The founder gets the full document (title, why, how, every section, a link to open it in the app)
when it is filed (the watchdog pass) or when a call about it starts, whichever comes first: **one email per
document**. If Resend answers 403 "only send testing emails to your own email address", the app shows "Email can
only go to your Resend account email until a domain is verified," and keeps the email in the in-app outbox.

**Onboarding.** Optional Email (trimmed, lowercased, EmailStr; error "Enter a valid email, like
name@example.com") and Mobile number (98765 43210, 09876543210, 919876543210, +91 98765-43210 → +919876543210;
anything that is not a 10-digit Indian mobile starting with 6–9 is refused in plain words). Two checkboxes, off
by default: "Call me when approvals wait" and "Email me documents for approval"; they prefill Call settings.

---

## 6. Frontend (follow CLAUDE.md section 9 design system)

1. **Call settings** (sidebar: "Calls")
   - Phone number (+91 prefilled), "Call me when approvals wait" toggle (opt-in),
     mode: "In-app call (free)" / "Real phone call (uses Bolna credits)", quiet hours,
     "Don't call today".
   - Copy: "We only call the number you add here. Calls never approve anything without your tap."

2. **Simulate call button**
   - On the Dashboard next to pending approvals, and on the Calls page.
   - Label: "Simulate call". Opens a small menu: "In-app call" · "Real phone call".
   - Real phone call option is disabled with a reason if phone/opt-in/keys are missing.
   - After click: toast "Calling +91 98xxx xx210…" (number masked), then live status.

3. **In-app call screen** (browser mode)
   - Full-screen sheet: agent seal "CEO", "StartupOS CEO is calling", ringtone (respect mute),
     Answer / Decline.
   - On answer: speak `script` with `speechSynthesis` (prefer an `en-IN` voice), show live captions.
   - Reply by mic (`webkitSpeechRecognition` where available) or buttons:
     "Approve it", "Explain more", "Call me in 10 min", "End call".
   - If the tab is hidden: show a browser Notification "CEO agent is calling: 2 approvals waiting".

4. **Live phone-call status** (bolna mode)
   - Status line updates by polling `GET /api/calls/{id}`: Queued → Ringing → On call → Ended.
   - After end: duration, cost (from `total_cost`), recording link, transcript in serif.

5. **Confirm card** (both modes)
   - "On the call you asked to approve Registration checklist." Quote the evidence line.
   - Buttons: "Approve" (fires the stamp animation) · "Not now".

6. **Boardroom**: each call appears as a minutes entry from the CEO seal: "Called Sanjay (1 min 12 s).
   Briefed on 2 pending approvals. Founder asked to approve Registration checklist."

---

## 7. Safety and limits

- Call only the founder's own number, only after opt-in. Mask the number in UI and logs.
- Keys live in `.env`; `.env` is git-ignored. Never log the API key or full phone number.
- Approval by voice only after the read-back and a clear yes; otherwise one tap in the app. Undo for 10 minutes.
- No call about a document that is already approved.
- Cooldown, quiet hours, pause; at most one live call per company.
- Show "Simulated / AI call" labelling in the UI; the agent says it is an AI if asked.
- Track credits: show the last call's `total_cost` on the Calls page.

---

## 8. Tests

- Watchdog: pending 4 min → no call; 6 min → call; cooldown and quiet hours respected.
- Bolna client with mocked HTTP: queued → in-progress → call-disconnected → completed
  (must not finish at call-disconnected); no-answer triggers browser fallback; balance-low surfaces
  "Bolna credits are low".
- Intent extractor: approve with valid id → pending_confirm; unknown id → none.
- Briefing: 5–8 points from the document, each ≤ 12 words; closing line present.
- Email: once per document; Resend 403 testing-only path → outbox.
- Contact details: email and mobile parsing (all formats, invalid input); no contact details → no call, no email.
- Voice approval: read-back + yes → approved; unclear → confirm card; undo.
- Approved document → no call; ringing call and call back cancelled after approval.
- Simulate endpoint validation messages.
- Frontend: Simulate call menu states; confirm card approves only after click.

---

## 9. Demo script (60 seconds)

1. Set `CALL_AFTER_MINUTES=1`. Leave the Registration checklist unapproved.
2. Either wait one minute or press **Simulate call → Real phone call**.
3. Phone rings; CEO agent briefs; say "Approve the checklist".
4. Call ends; app shows the confirm card with your words quoted; tap **Approve**; stamp lands;
   health score rises; Boardroom logs the call.
