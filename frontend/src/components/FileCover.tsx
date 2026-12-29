import type { CompanyInput } from "../api/types";
import { formatDate } from "../lib/format";
import { Logo } from "./Brand";

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-3 border-b border-rule py-2">
      <dt className="w-20 shrink-0 text-13 text-soft">{label}</dt>
      <dd className="min-h-6 min-w-0 break-words font-doc text-17 leading-snug">{value}</dd>
    </div>
  );
}

/** The front of the company file. Its label fills in as the founder types. */
export function FileCover({ input }: { input: CompanyInput }) {
  const place = [input.city, input.state].filter(Boolean).join(", ");
  return (
    <div className="cover mt-7 flex min-h-[460px] flex-col p-6 pl-14 sm:min-h-[540px] sm:p-9 sm:pl-20">
      <p><Logo size={30} tone="inherit" /></p>
      <div className="my-auto mr-3 rounded-[2px] bg-sheet p-5 text-ink sm:p-7">
        <p className="min-h-[1.1em] break-words text-27 font-semibold leading-[1.1] tracking-tight sm:text-36">{input.name || "Your company"}</p>
        <dl className="mt-4 border-t border-rule">
          <Line label="Founder" value={input.founder_name} />
          <Line label="Subject" value={input.idea} />
          <Line label="Business" value={input.sector === "food" ? "Food brand" : "Tech startup"} />
          <Line label="Place" value={place} />
          <Line label="Opened" value={formatDate(new Date().toISOString())} />
        </dl>
      </div>
      {/* The green lace that ties every office file shut. */}
      <svg aria-hidden="true" viewBox="0 0 60 130" className="absolute -right-3 bottom-10 w-14 sm:-right-7">
        <path d="M2 26C30 18 44 30 38 52S24 92 34 122" fill="none" stroke="var(--stamp)" strokeWidth="4.5" strokeLinecap="round" />
        <path d="m32.5 114 3 12" stroke="var(--rule)" strokeWidth="6" strokeLinecap="round" />
        <circle cx="4" cy="26" r="6" fill="var(--paper)" stroke="var(--rule-strong)" strokeWidth="2" />
      </svg>
    </div>
  );
}
