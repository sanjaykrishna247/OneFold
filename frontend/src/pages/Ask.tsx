import { useState } from "react";
import { api } from "../api/client";
import { useAction, useCompany } from "../api/hooks";
import { PageHeader, Seal, Sources } from "../components/bits";
import { PersonaCard } from "../components/PersonaCard";
import { useAskHistory } from "../lib/askHistory";

const LEGAL = {
  food: ["Which licence do I need to sell food?", "Can I put “organic” on the packet?", "Do I need GST from day one?", "Which company type should I choose?"],
  tech: ["Which company type should I choose?", "Do I need GST from day one?", "What should a privacy policy cover?", "How do I get startup recognition?"],
};
const CUSTOMER = ["Would you try this?", "What would you pay for it?", "What would make you trust it?", "Where would you like to buy it?"];
const PEOPLE = [["legal", "Legal", "Company rules, tax and data, from official sources", "compliance"], ["customers", "Customer panel", "Five people who might buy from you", "customer_panel"]] as const;

export function Ask() {
  const company = useCompany();
  const [who, setWho] = useState<"legal" | "customers">("legal");
  const [text, setText] = useState("");
  const history = useAskHistory();
  const results = history.companyId === String(company.id) ? history.results : [];
  const chat = useAction(api.chat);
  const personas = useAction(api.askPersonas);
  const busy = chat.busy || personas.busy;

  async function ask(raw: string) {
    const question = raw.trim();
    if (question.length < 2 || busy) return;
    const base = { id: Date.now(), question };
    history.add(String(company.id), who === "legal" ? { ...base, who, reply: await chat.run(company.id, question) } : { ...base, who, reply: await personas.run(company.id, question) });
    setText("");
  }

  return (
    <>
      <PageHeader title="Ask">Legal answers come only from the knowledge base, with their sources. Customer answers are simulated.</PageHeader>
      <form className="rounded-[10px] bg-wash p-5 sm:p-7" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <fieldset>
          <legend className="mb-2 font-semibold">Who do you want to ask?</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {PEOPLE.map(([value, label, detail, agent]) => (
              <label key={value} className="choice">
                <input type="radio" name="who" checked={who === value} onChange={() => setWho(value)} />
                <Seal agent={agent} size={40} />
                <span><span className="block text-17 font-semibold">{label}</span><span className="text-soft">{detail}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="q" className="mt-6 block font-semibold">Your question</label>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <input id="q" maxLength={300} className="field !mt-0 min-w-0 flex-1 basis-60" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn btn-stamp" disabled={busy || text.trim().length < 2}>{who === "legal" ? "Ask Legal" : "Ask the panel"}</button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {(who === "legal" ? LEGAL[company.sector] : CUSTOMER).map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => ask(q)}>{q}</button>)}
        </div>
      </form>
      <div className="mt-8 grid gap-5" aria-live="polite">
        {busy && <p className="font-doc text-17 text-soft">{who === "legal" ? "Legal is looking through the sources." : "The panel is thinking it over."}{company.mode === "ai" ? " With the AI this takes a few seconds." : ""}</p>}
        {results.map((r) => (
          <article key={r.id} className="sheet p-6 sm:p-9">
            <h2 className="text-21">{r.question}</h2>
            {r.who === "legal" ? (
              <>
                <p className="mt-3 max-w-[72ch] font-doc text-17 leading-[1.6]">{r.reply.answer}</p>
                <Sources ids={r.reply.cites} />
                <p className="mt-5 text-13 text-soft">Guidance from official sources, not legal advice. Check key steps with a CA or lawyer.</p>
              </>
            ) : (
              <>
                <p className="mt-1 text-soft">{(["yes", "maybe", "no"] as const).map((v) => `${r.reply.filter((p) => p.would_buy === v).length} ${v}`).join(", ")}</p>
                <ul className="mt-2">{r.reply.map((p) => <PersonaCard key={p.persona.id} item={p} />)}</ul>
                <p className="text-13 text-soft">Simulated feedback. Validate with real customers.</p>
              </>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
