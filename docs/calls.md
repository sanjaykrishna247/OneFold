# CEO calls you

The spec for this feature is in `CALL_FEATURE.md`.

## What it does

When a document has been waiting for approval for `CALL_AFTER_MINUTES` minutes, the CEO agent calls the
founder. The call gives a briefing of under a minute: the current stage, the health score, what is
waiting, what comes next, and one tip.

The founder can answer in three ways:

- **Approve it.** The CEO reads it back ("You want to approve <title>, correct?"). A clear yes approves it
  in the app after the call, with Undo for 10 minutes. Anything less clear shows a confirm card instead.
- **Explain more.** The CEO reads out the document's own "why" and its first step.
- **Call me in 10 minutes.** After the founder confirms, the app calls back once.

Every call is written to the Boardroom by the CEO.

There are two ways to call:

| Mode | What happens | Cost |
|---|---|---|
| In-app call | The page rings. The browser speaks the briefing, and the founder answers by voice or with buttons. | Free |
| Real phone call | Bolna's voice AI rings the founder's mobile and talks live. If the founder doesn't answer, the in-app call rings instead. | Bolna credits |

**Simulate call**, on the Dashboard and on the Calls page, runs the same steps at once. It skips
the wait, the gap between calls and the quiet hours.

## How it works

- `services/call_watchdog.py` checks every 30 seconds, but only for companies that turned calls
  on. A call starts only when all of these hold:
  - no call is running;
  - it is not quiet hours;
  - calls are not paused;
  - no call was made in the last `CALL_COOLDOWN_MINUTES` minutes.

  A "call me back" request skips the last rule.
- `voice/briefing.py` and `voice/points.py` build the briefing from the database at call time: the oldest
  waiting document in 5 to 8 points from its own content, then "For a clearer view, open the document in the
  app, or in the email I sent you."
- `services/email.py` emails each waiting document once through Resend (the outbox keeps what Resend refuses).
- `services/approval.py` is the one place documents are approved; it also cancels calls about them.
- `voice/caller.py` starts a call and finishes it. `voice/bolna_call.py` places a Bolna call and
  checks its status every 5 seconds until it ends. It ignores `call-disconnected`, because that is
  not the end of the call.
- `voice/intent.py` reads the transcript and works out what the founder asked for (prompt 13, or
  word rules without a key). It drops any document id that is not in the waiting list.
- `api/calls.py` has the routes. A document is approved by a voice approval (read-back + clear yes, undo for 10 minutes) or by `/intent/confirm`.

## Real phone calls: one-time setup

1. In platform.bolna.ai, create the agent described in `CALL_FEATURE.md`, section 4. It needs the
   same variable names: `founder_name`, `company_name`, `stage`, `health_score`, `pending_items`,
   `next_steps` and `how_to`.
2. Put `BOLNA_AGENT_ID=` in `.env`. The key is already there. Restart `make dev`.
3. On the Calls page:
   1. Add your number with its country code.
   2. Turn on "Call me when approvals wait".
   3. Choose "Real phone call".

## Demo

1. Set `CALL_AFTER_MINUTES=1`.
2. Leave a document waiting.
3. Either wait one minute, or press **Simulate call**.
4. On the call, say or tap "Approve it", then end the call.
5. Tap **Approve** on the confirm card. The stamp lands, the health score rises, and the call
   appears in the Boardroom.
