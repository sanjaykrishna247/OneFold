import { useState } from "react";
import { api } from "../api/client";
import { useAction, useCallSettings, useCalls, useCompany, useEmails } from "../api/hooks";
import type { Call, CallSettings, EmailItem } from "../api/types";
import { Dialog } from "../components/Dialog";
import { Loading, PageHeader, Seal } from "../components/bits";
import { Icon } from "../components/Icon";
import { SimulateCall } from "../components/SimulateCall";
import { formatDate, formatTime } from "../lib/format";
import { useUi } from "../lib/ui";
import { callStatusWords, durationWords, transcriptLines } from "../lib/voice";

const TRIGGER: Record<Call["trigger"], string> = { watchdog: "Approval waiting", simulate: "Simulated", callback: "Call back you asked for", fallback: "In-app after a missed phone call" };

function Settings({ prefs }: { prefs: CallSettings }) {
  const company = useCompany();
  const save = useAction(api.saveCallSettings);
  // the in-app call still works without a number; automatic calls need one
  const pause = useAction(api.pauseCalls);
  const resume = useAction(api.resumeCalls);
  const notify = useUi((s) => s.notify);
  const [editing, setEditing] = useState(!prefs.phone_set);
  const [phone, setPhone] = useState("+91 ");
  const [quiet, setQuiet] = useState(prefs.quiet_hours);

  const savePhone = async () => {
    await save.run(company.id, { phone_e164: phone.replace(/\s/g, "") });
    setEditing(false);
    notify("Phone number saved.");
  };

  return (
    <section className="sheet p-6 sm:p-8" aria-labelledby="call-settings">
      <h2 id="call-settings" className="text-21">Call settings</h2>
      <p className="mt-1 max-w-[64ch] text-soft">We only call the number you add here. A document is approved by voice only after the CEO reads it back and you clearly say yes.</p>

      <div className="mt-6 grid gap-6">
        <div>
          <p className="font-semibold">Your phone number</p>
          {editing ? (
            <form className="mt-2 flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); void savePhone(); }}>
              <label className="sr-only" htmlFor="call-phone">Phone number with country code</label>
              <input id="call-phone" className="field max-w-64" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <button className="btn btn-primary" disabled={save.busy}>Save number</button>
              {prefs.phone_set && <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>}
            </form>
          ) : (
            <p className="mt-1 flex flex-wrap items-center gap-3"><span className="text-17">{prefs.phone_masked}</span>
              <button className="link" onClick={() => setEditing(true)}>Change number</button></p>
          )}
        </div>

        <label className="flex max-w-[64ch] items-start gap-3">
          <input type="checkbox" className="switch mt-0.5" checked={prefs.opted_in} disabled={!prefs.phone_set}
            onChange={(e) => void save.run(company.id, { opted_in: e.target.checked })} />
          <span><span className="block font-semibold">Call me when approvals wait</span>
            <span className="block text-13 text-soft">{prefs.phone_set
              ? `The CEO calls when a document has waited ${prefs.call_after_minutes} minutes, at most once every ${prefs.cooldown_minutes} minutes.`
              : "Save your mobile number first."}</span></span>
        </label>

        <label className={`flex max-w-[64ch] items-start gap-3 ${prefs.email_set ? "" : "opacity-55"}`}>
          <input type="checkbox" className="switch mt-0.5" checked={prefs.email_opt_in} disabled={!prefs.email_set}
            onChange={(e) => void save.run(company.id, { email_opt_in: e.target.checked })} />
          <span><span className="block font-semibold">Email me documents for approval</span>
            <span className="block text-13 text-soft">{prefs.email_set
              ? `One email per document to ${prefs.email_masked}, with a link to open it.${prefs.email_ready ? "" : " Add RESEND_API_KEY to .env to send them; until then they wait in the outbox."}`
              : "This file was opened without an email address, so emails are off."}</span></span>
        </label>

        <fieldset>
          <legend className="font-semibold">How to call</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {([["browser", "In-app call (free)", "This page rings and the CEO speaks through your browser."],
              ["bolna", "Real phone call (uses Bolna credits)", prefs.bolna_problem ?? "Bolna's voice AI rings your mobile and talks live."]] as const).map(([value, label, note]) => (
              <label key={value} className={`mode-card ${prefs.provider === value ? "is-on" : ""}`}>
                <input type="radio" name="call-mode" className="sr-only" checked={prefs.provider === value}
                  onChange={() => void save.run(company.id, { provider: value })} />
                <span className="font-semibold">{label}</span>
                <span className="text-13 text-soft">{note}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-end gap-6">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); void save.run(company.id, { quiet_hours: quiet.trim() }).then(() => notify("Quiet hours saved.")); }}>
            <label className="font-semibold">Quiet hours<input className="field w-40" value={quiet} onChange={(e) => setQuiet(e.target.value)} placeholder="21:30-08:00" /></label>
            <button className="btn">Save</button>
          </form>
          {prefs.paused_until
            ? <p className="flex flex-wrap items-center gap-3">Paused until {formatTime(prefs.paused_until)}<button className="link" onClick={() => void resume.run(company.id)}>Resume calls</button></p>
            : <button className="btn" onClick={() => void pause.run(company.id, null)}>Don't call today</button>}
        </div>
        {prefs.callback_at && <p className="text-soft">Calling you back at {formatTime(prefs.callback_at)}, as you asked.</p>}
      </div>
    </section>
  );
}

function CallRow({ call }: { call: Call }) {
  const [open, setOpen] = useState(false);
  const lines = transcriptLines(call.transcript);
  const answered = call.status === "completed";
  return (
    <li className="border-b border-rule py-4 last:border-0">
      <div className="flex flex-wrap items-start gap-3">
        <Seal agent="ceo" size={32} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-semibold">{call.provider === "bolna" ? `Phone call to ${call.phone_masked}` : "In-app call"}</span>
            <time className="text-13 text-soft" dateTime={call.created_at}>{formatDate(call.created_at)}, {formatTime(call.created_at)}</time>
          </p>
          <p className="text-13 text-soft">
            {TRIGGER[call.trigger]}, <span className={answered ? "text-seal" : call.active ? "text-stamp" : ""}>{callStatusWords[call.status] ?? call.status}</span>
            {answered && <>, {durationWords(call.duration_s)}</>}
            {call.cost != null && <>, cost {call.cost}</>}
          </p>
          {call.error && <p className="mt-1 text-13 text-flag">{call.error}</p>}
          {call.intent && call.intent.intent !== "none" && (
            <p className="mt-1 text-13">You asked: <span className="font-doc">“{call.intent.evidence ?? call.intent.question}”</span>
              {call.intent_status === "confirmed" && <span className="text-seal">, confirmed</span>}
              {call.intent_status === "voice_approved" && <span className="text-seal">, approved by voice</span>}
              {call.intent_status === "undone" && <span className="text-soft">, voice approval undone</span>}
              {call.intent_status === "dismissed" && <span className="text-soft">, not now</span>}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-4 text-13">
            {lines.length > 0 && <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide transcript" : "Read transcript"}</button>}
            {call.recording_url && <a className="link" href={call.recording_url} target="_blank" rel="noreferrer">Listen to the recording</a>}
          </div>
          {open && (
            <ol className="mt-3 grid gap-2 border-l-2 border-rule pl-4">
              {lines.map((l, i) => <li key={i}><span className="text-13 font-semibold text-soft">{l.who === "founder" ? "You" : "CEO"}</span><p className="font-doc">{l.text}</p></li>)}
            </ol>
          )}
        </div>
      </div>
    </li>
  );
}

const EMAIL_STATUS: Record<EmailItem["status"], string> = { sent: "Sent", outbox: "In the outbox", failed: "Not sent" };

/** Emails about documents, including the outbox when Resend will not send yet. */
function Emails() {
  const emails = useEmails();
  const [open, setOpen] = useState<EmailItem | null>(null);
  if (!emails.length) return null;
  return (
    <section aria-labelledby="email-log">
      <h2 id="email-log" className="mb-3 text-21">Emails</h2>
      <ol className="sheet px-6">
        {emails.map((m) => (
          <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-rule py-4 last:border-0">
            <div className="min-w-0">
              <p className="font-semibold">{m.subject}</p>
              <p className="text-13 text-soft">To {m.to}, {formatDate(m.created_at)}, {formatTime(m.created_at)},{" "}
                <span className={m.status === "sent" ? "text-seal" : m.status === "failed" ? "text-flag" : "text-brass"}>{EMAIL_STATUS[m.status]}</span></p>
              {m.error && <p className="mt-1 text-13">{m.error}</p>}
            </div>
            <button className="link text-13" onClick={() => setOpen(m)}>Read the email</button>
          </li>
        ))}
      </ol>
      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open?.subject ?? "Email"}>
        {open && <iframe title={open.subject} sandbox="" srcDoc={open.html} className="h-[60vh] w-full rounded-md border border-rule bg-sheet" />}
      </Dialog>
    </section>
  );
}

export function Calls() {
  const prefs = useCallSettings();
  const calls = useCalls();
  if (!prefs) return <Loading />;
  return (
    <>
      <PageHeader title="Calls" actions={<SimulateCall primary />}>When a document waits, your CEO agent calls with a one-minute briefing.</PageHeader>
      <div className="grid gap-8">
        <Settings prefs={prefs} />
        <section aria-labelledby="call-log">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="call-log" className="text-21">Call log</h2>
            {prefs.last_cost != null && <p className="text-13 text-soft">Last phone call cost {prefs.last_cost} Bolna credits</p>}
          </div>
          {calls.length === 0 ? (
            <div className="sheet flex items-center gap-4 p-6">
              <Icon name="phone" size={24} />
              <p className="font-doc text-17 text-soft">No calls yet. Press Simulate call to hear the briefing now.</p>
            </div>
          ) : <ol className="sheet px-6">{calls.map((c) => <CallRow key={c.id} call={c} />)}</ol>}
          <p className="mt-3 text-13 text-soft">These are AI calls from your CEO agent. Simulated calls are marked as such.</p>
        </section>
        <Emails />
      </div>
    </>
  );
}
