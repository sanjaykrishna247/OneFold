import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useAction, useActiveCall, useCalls, useOutputs } from "../api/hooks";
import type { Call, Company } from "../api/types";
import { useUi } from "../lib/ui";
import { callStatusWords, canListen, listen, ringMuted, setRingMuted, speak, startRing, stopSpeaking, transcriptLines } from "../lib/voice";
import { ApprovalStamp } from "./ApprovalStamp";
import { Icon } from "./Icon";
import { Seal } from "./bits";
import { serverDate } from "../lib/format";

const QUICK = [["Approve it", "Approve it"], ["Explain more", "Explain more"], ["Call me in 10 min", "Call me in 10 minutes"]] as const;
const READ_BACK = [["Yes, approve it", "Yes"], ["No", "No, not yet"]] as const;
const UNDO_MS = 10 * 60_000;

function pendingWords(call: Call) {
  const n = call.briefing.facts?.pending.length ?? 0;
  return n ? `${n} approval${n === 1 ? "" : "s"} waiting` : "A quick update on your file";
}

/** The in-app call: rings, the CEO speaks the briefing, and the founder answers by voice or buttons. */
function InAppCall({ call }: { call: Call }) {
  const [muted, setMuted] = useState(ringMuted);
  const [speaking, setSpeaking] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState(() => transcriptLines(call.transcript));
  const stopHearing = useRef<() => void>(() => {});
  const captions = useRef<HTMLOListElement>(null);
  const notify = useUi((s) => s.notify);
  const ringing = call.status === "ringing";

  useEffect(() => {
    if (!ringing || muted) return;
    return startRing();
  }, [ringing, muted]);

  useEffect(() => {
    if (!ringing || !document.hidden || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const note = new Notification("CEO agent is calling", { body: pendingWords(call), tag: `call-${call.id}` });
    note.onclick = () => window.focus();
    return () => note.close();
  }, [ringing, call]);

  useEffect(() => () => { stopSpeaking(); stopHearing.current(); }, []);
  useEffect(() => { captions.current?.lastElementChild?.scrollIntoView({ block: "end" }); }, [lines]);

  const say = (text: string, after?: () => void) => {
    setSpeaking(true);
    speak(text, () => { setSpeaking(false); after?.(); });
  };

  const answer = async () => {
    setBusy(true);
    try {
      const live = await api.answerCall(call.id);
      setLines(transcriptLines(live.transcript));
      say(live.script);
    } catch (e) { notify(e instanceof Error ? e.message : "The call could not be answered."); }
    finally { setBusy(false); }
  };

  const reply = async (text: string) => {
    stopSpeaking();
    setBusy(true);
    try {
      const res = await api.replyCall(call.id, text);
      setLines(transcriptLines(res.call.transcript));
      say(res.reply, res.end ? () => notify("Call ended. Anything you asked for is waiting for your tap.") : undefined);
    } catch (e) { notify(e instanceof Error ? e.message : "The CEO did not hear that. Try again."); }
    finally { setBusy(false); }
  };

  const hangUp = async (declined: boolean) => {
    stopSpeaking();
    stopHearing.current();
    try { await api.endCall(call.id, declined); } catch (e) { notify(e instanceof Error ? e.message : "The call could not be ended."); }
  };

  const mic = () => {
    if (hearing) { stopHearing.current(); return; }
    stopSpeaking();
    setHearing(true);
    stopHearing.current = listen((text) => void reply(text), () => setHearing(false));
  };

  return (
    <div className="call-backdrop" role="dialog" aria-modal="true" aria-labelledby="call-title">
      <section className="call-sheet">
        <div className="flex items-start justify-between gap-4">
          <span className="rounded-full bg-wash px-3 py-1 text-13 font-semibold">{call.trigger === "simulate" ? "Simulated AI call" : "AI call"}</span>
          <button className="btn btn-icon" aria-pressed={!muted} aria-label={muted ? "Turn the ringtone on" : "Mute the ringtone"}
            onClick={() => { setMuted(!muted); setRingMuted(!muted); }}>
            <span className={muted ? "opacity-40" : ""}><Icon name="megaphone" /></span>
          </button>
        </div>
        <div className="mt-4 flex flex-col items-center text-center">
          <span className={ringing ? "call-pulse" : ""}><Seal agent="ceo" size={76} /></span>
          <h2 id="call-title" className="mt-5 text-27">{ringing ? "OneFold CEO is calling" : "On call with your CEO"}</h2>
          <p className="mt-1 text-soft">{ringing ? pendingWords(call) : speaking ? "Speaking…" : hearing ? "Listening…" : "Your turn: speak or tap an answer"}</p>
        </div>

        {ringing ? (
          <div className="mt-8 grid grid-cols-2 gap-3">
            <button className="btn" onClick={() => void hangUp(true)}>Decline</button>
            <button className="btn btn-call" disabled={busy} onClick={() => void answer()}><Icon name="phone" /> Answer</button>
          </div>
        ) : (
          <>
            <ol ref={captions} className="call-captions" aria-live="polite">
              {lines.map((l, i) => (
                <li key={i} className={l.who === "founder" ? "is-founder" : ""}>
                  <span className="text-13 font-semibold text-soft">{l.who === "founder" ? "You" : "CEO"}</span>
                  <p className="font-doc">{l.text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap gap-2">
              {(lines.at(-1)?.who === "ceo" && /correct\?$/.test(lines.at(-1)!.text) ? READ_BACK : QUICK).map(([label, text]) => (
                <button key={label} className="chip" disabled={busy} onClick={() => void reply(text)}>{label}</button>
              ))}
              {canListen() && (
                <button className="chip" aria-pressed={hearing} disabled={busy} onClick={mic}><Icon name="mic" size={16} />{hearing ? "Stop listening" : "Speak"}</button>
              )}
            </div>
            <button className="btn btn-hangup mt-5 w-full" onClick={() => void hangUp(false)}><Icon name="phone" /> End call</button>
          </>
        )}
        <p className="mt-4 text-center text-13 text-soft">The CEO reads a document back before approving it. You can undo for 10 minutes.</p>
      </section>
    </div>
  );
}

/** A real phone call through Bolna: a small live status line while it runs. */
function PhoneCallStatus({ call }: { call: Call }) {
  return (
    <div className="call-pill" role="status">
      <Seal agent="ceo" size={30} />
      <span className="min-w-0">
        <span className="block font-semibold">{callStatusWords[call.status] ?? "Calling"}</span>
        <span className="block truncate text-13 text-soft">Real phone call to {call.phone_masked}</span>
      </span>
      {call.status === "in-progress" && <span className="writing ml-1"><i /><i /><i /></span>}
    </div>
  );
}

/** After a call: what the founder asked for, waiting for one tap. Nothing happens without it. */
function ConfirmCard({ call, onApproved }: { call: Call; onApproved: (title: string, date: string) => void }) {
  const outputs = useOutputs();
  const confirm = useAction(api.confirmCall);
  const dismiss = useAction(api.dismissCall);
  const intent = call.intent!;
  const doc = outputs.find((o) => o.id === intent.output_id);
  return (
    <section className="call-confirm" aria-label="Confirm what you asked on the call">
      <div className="flex items-center gap-3"><Seal agent="ceo" size={30} /><h2 className="text-17">From your call</h2></div>
      <p className="mt-3">{intent.intent === "approve"
        ? <>On the call you asked to approve <b className="font-semibold">{doc?.title ?? "a document"}</b>. Confirm?</>
        : <>On the call you asked me to call you back in <b className="font-semibold">{intent.snooze_minutes} minutes</b>.</>}</p>
      {intent.evidence && <blockquote className="mt-2 border-l-2 border-rule pl-3 font-doc text-soft">“{intent.evidence}”</blockquote>}
      {intent.intent === "approve" && <p className="mt-2 text-13 text-soft">You did not clearly say yes on the call, so it waits for your tap.</p>}
      <div className="mt-4 flex gap-2">
        <button className="btn btn-stamp" disabled={confirm.busy} onClick={async () => {
          const res = await confirm.run(call.id);
          if (intent.intent === "approve") onApproved(doc?.title ?? "Document", res.output?.approved_at ?? new Date().toISOString());
        }}>{intent.intent === "approve" ? "Approve" : "Call me back"}</button>
        <button className="btn" disabled={dismiss.busy} onClick={() => void dismiss.run(call.id)}>Not now</button>
      </div>
    </section>
  );
}

/** A document approved by voice: the stamp, the founder's own words, and Undo for 10 minutes. */
function VoiceApprovedCard({ call, founder }: { call: Call; founder: string }) {
  const outputs = useOutputs();
  const undo = useAction(api.undoVoiceApproval);
  const [hidden, setHidden] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 15_000); return () => window.clearInterval(t); }, []);
  const left = UNDO_MS - (Date.now() - serverDate(call.voice_approved_at!).getTime());
  if (hidden || left <= 0) return null;
  const doc = outputs.find((o) => o.id === call.intent?.output_id);
  return (
    <section className="call-confirm" aria-label="Approved by voice on the call">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3"><Seal agent="ceo" size={30} /><h2 className="text-17">Approved by voice on the call</h2></div>
        <button className="btn btn-icon -mr-2 -mt-1" aria-label="Close" onClick={() => setHidden(true)}><Icon name="close" size={18} /></button>
      </div>
      <div className="mt-1 flex justify-center"><ApprovalStamp date={call.voice_approved_at!} founder={founder} landing width={170} /></div>
      <p className="mt-2"><b className="font-semibold">{doc?.title ?? "The document"}</b> is approved.</p>
      {call.intent?.evidence && <blockquote className="mt-2 border-l-2 border-rule pl-3 font-doc text-soft">“{call.intent.evidence}”</blockquote>}
      <div className="mt-4 flex items-center gap-3">
        <button className="btn" disabled={undo.busy} onClick={() => void undo.run(call.id)}>Undo</button>
        <span className="text-13 text-soft">Undo closes in {Math.max(1, Math.ceil(left / 60_000))} min</span>
      </div>
    </section>
  );
}

/** Everything about calls that can appear on any page. */
export function CallLayer({ company }: { company: Company }) {
  const active = useActiveCall();
  const calls = useCalls();
  const toConfirm = calls.filter((c) => c.intent_status === "pending_confirm" && c.intent);
  const byVoice = calls.filter((c) => c.intent_status === "voice_approved" && c.voice_approved_at && Date.now() - serverDate(c.voice_approved_at).getTime() < UNDO_MS);
  const [stamp, setStamp] = useState<{ title: string; date: string } | null>(null);
  useEffect(() => {
    if (!stamp) return;
    const timer = window.setTimeout(() => setStamp(null), 1800);
    return () => window.clearTimeout(timer);
  }, [stamp]);
  return (
    <>
      {active?.provider === "browser" && (active.status === "ringing" || active.status === "live") && <InAppCall key={active.id} call={active} />}
      <div className="call-dock no-print">
        {active?.provider === "bolna" && <PhoneCallStatus call={active} />}
        {stamp && (
          <div className="call-confirm text-center" role="status">
            <ApprovalStamp date={stamp.date} founder={company.founder_name} landing width={180} />
            <p className="mt-2 font-semibold">{stamp.title} approved</p>
          </div>
        )}
        {byVoice.slice(0, 1).map((c) => <VoiceApprovedCard key={c.id} call={c} founder={company.founder_name} />)}
        {toConfirm.slice(0, 2).map((c) => <ConfirmCard key={c.id} call={c} onApproved={(title, date) => setStamp({ title, date })} />)}
      </div>
    </>
  );
}
