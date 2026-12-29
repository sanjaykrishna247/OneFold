import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAction, useCompany, usePitchSessions } from "../api/hooks";
import type { PitchSession } from "../api/types";
import { PageHeader } from "../components/bits";
import { formatDate } from "../lib/format";

const PANEL = [["The sceptic", "Risk and competition"], ["The tech investor", "Product and scale"], ["The market expert", "Customers and pricing"]];

export function InvestorRoom() {
  const company = useCompany();
  const sessions = usePitchSessions();
  const start = useAction(api.startSession);
  const answer = useAction(api.answer);
  const [session, setSession] = useState<PitchSession | null>(null);
  const [text, setText] = useState("");
  const begin = async () => { setText(""); setSession(await start.run(company.id)); };

  if (session?.result) {
    const { result } = session;
    const weakest = result.scores.reduce((low, s, i) => (s.value < result.scores[low].value ? i : low), 0);
    const before = sessions.filter((s) => s.id !== session.id).at(-1);
    return (
      <>
        <PageHeader title="How you answered" actions={<><button className="btn btn-stamp" onClick={begin}>Practise again</button><Link className="btn" to="/pitch-kit">Open the pitch kit</Link></>}>
          {result.method === "ai" ? "Scored by the simulated investor panel, with a tip on each answer." : "Scored on three plain checks: a sensible length, a real number, and how you know. It does not judge the business itself."}
        </PageHeader>
        <div className="sheet p-6 sm:p-10">
          <div className="grid items-center gap-x-12 gap-y-6 md:grid-cols-[180px_1fr]">
            <p><span className="text-[96px] font-semibold leading-[0.9] tracking-tighter">{result.overall}</span><span className="block text-soft">out of 100{before && `, ${before.overall} last time`}</span></p>
            <p className="font-doc text-21 leading-[1.5]">{result.verdict}</p>
          </div>
          {(result.top_strengths?.length || result.top_fixes?.length) ? (
            <div className="doc mt-8 grid gap-x-12 gap-y-6 sm:grid-cols-2">
              <div><h3 className="!mt-0">Keep</h3><ul className="dash">{result.top_strengths?.map((s) => <li key={s}>{s}</li>)}</ul></div>
              <div><h3 className="!mt-0">Fix first</h3><ul className="dash">{result.top_fixes?.map((s) => <li key={s}>{s}</li>)}</ul></div>
            </div>
          ) : null}
          <ol className="mt-9 border-t border-ink">
            {session.questions.map((q, i) => (
              <li key={i} className="border-b border-rule py-5">
                <div className="flex items-start justify-between gap-6"><h2 className="text-17">{q.question}</h2><p className="whitespace-nowrap font-semibold">{result.scores[i]?.value ?? 0} of 10</p></div>
                <div aria-hidden="true" className="my-3 h-2.5 rounded-full bg-wash"><div className={`h-full rounded-full ${i === weakest ? "bg-stamp" : "bg-seal"}`} style={{ width: `${(result.scores[i]?.value ?? 0) * 10}%` }} /></div>
                <p className="font-semibold">{result.scores[i]?.tip}</p>
                <p className="mt-1 whitespace-pre-wrap font-doc text-17 text-soft">{session.answers[i] || "No answer given."}</p>
              </li>
            ))}
          </ol>
        </div>
      </>
    );
  }

  if (session?.question) {
    const q = session.question;
    const last = session.index === session.total - 1;
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    return (
      <>
        <PageHeader title="Investor room" actions={<button className="btn" onClick={() => setSession(null)}>Leave the room</button>}>Answer the way you would in the real room.</PageHeader>
        <div className="sheet p-6 sm:p-10">
          <div className="mb-8 flex gap-1.5" aria-label={`Question ${session.index + 1} of ${session.total}`} role="img">
            {Array.from({ length: session.total }, (_, i) => <span key={i} className={`h-2 flex-1 rounded-full ${i < session.index ? "bg-seal" : i === session.index ? "bg-stamp" : "bg-rule"}`} />)}
          </div>
          <p className="text-soft"><span className="font-semibold text-ink">{q.investor}</span> asks about {q.angle.toLowerCase()}. Question {session.index + 1} of {session.total}.</p>
          <h2 className="mt-3 font-doc text-27 font-normal leading-[1.3] tracking-normal sm:text-36">{q.question}</h2>
          <form className="mt-8" onSubmit={async (e) => { e.preventDefault(); const next = await answer.run(session.id, text); setText(""); setSession(next); }}>
            <label htmlFor="answer" className="font-semibold">Your answer</label>
            <textarea id="answer" key={session.index} autoFocus rows={6} className="box mt-2" value={text} onChange={(e) => setText(e.target.value)} />
            <p className="mt-1 text-soft">{words} {words === 1 ? "word" : "words"}. Aim for 20 to 110, with one real number and how you know it.</p>
            <button className="btn btn-stamp mt-5" disabled={answer.busy}>{answer.busy ? "The panel is listening" : last ? "Finish and see my score" : "Next question"}</button>
          </form>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Investor room" actions={<button className="btn btn-stamp px-7" disabled={start.busy} onClick={begin}>Start pitch practice</button>}>
        Six hard questions from three simulated investors. Answer the way you would in the room.
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-3">
        {PANEL.map(([name, angle]) => <div key={name} className="sheet border-t-4 border-stamp p-6"><h2 className="text-21">{name}</h2><p className="mt-1 font-doc text-17">{angle}</p></div>)}
      </div>
      {sessions.length > 0 && (
        <section className="mt-10 max-w-[560px]">
          <h2 className="border-b border-ink pb-3 text-21">Your practice so far</h2>
          <ol>{sessions.slice(-5).map((s) => <li key={s.id} className="flex justify-between border-b border-rule py-3"><span className="text-soft">{formatDate(s.at)}</span><span className="font-semibold">{s.overall} out of 100</span></li>)}</ol>
        </section>
      )}
    </>
  );
}
