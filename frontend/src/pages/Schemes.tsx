import { useSchemes } from "../api/hooks";
import { Loading, PageHeader, Sources } from "../components/bits";

const LABEL = { "likely eligible": "Likely eligible", "check eligibility": "Check eligibility", "not eligible": "Not eligible" };

export function Schemes() {
  const { data: schemes, isPending } = useSchemes();
  if (isPending || !schemes) return <Loading label="Matching schemes" />;
  return (
    <>
      <PageHeader title="Schemes">Government support that may fit your company, compared with your profile.</PageHeader>
      <div className="sheet">
        {schemes.map((s) => {
          const likely = s.status === "likely eligible";
          return (
            <article key={s.id} className="grid gap-x-10 gap-y-4 border-b border-rule p-6 last:border-0 sm:p-9 md:grid-cols-[210px_1fr]">
              <header>
                <span className={`inline-block rounded-full border-[1.5px] border-[var(--brass)] px-3 py-0.5 font-semibold ${likely ? "bg-[var(--brass)] text-sheet" : s.status === "not eligible" ? "!border-[var(--rule-strong)] text-soft" : "text-brass"}`}>{LABEL[s.status]}</span>
                <h2 className="mt-4 text-21">{s.scheme}</h2>
                {s.authority && <p className="mt-1 text-soft">{s.authority}</p>}
              </header>
              <div className="font-doc text-17 leading-[1.6]">
                <p>{s.why}</p>
                <h3 className="mt-4 font-ui text-15">What you could get</h3><p>{s.benefits}</p>
                <h3 className="mt-4 font-ui text-15">Next step</h3><p>{s.next_step}</p>
                <div className="mt-3"><Sources ids={s.cites} /></div>
              </div>
            </article>
          );
        })}
      </div>
      <p className="mt-5 text-13 text-soft">Guidance from official sources, not legal advice. Check key steps with a CA or lawyer.</p>
    </>
  );
}
