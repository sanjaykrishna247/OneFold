import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAction } from "../api/hooks";
import { useCurrentFile } from "../lib/currentFile";
import type { CompanyInput } from "../api/types";
import { cleanInput, CompanyFields } from "../components/CompanyFields";
import { Logo } from "../components/Brand";
import { FileCover } from "../components/FileCover";
import { useUi } from "../lib/ui";
import { cleanEmail, cleanMobile, EMAIL_ERROR, MOBILE_ERROR } from "../lib/contact";

/** Optional contact details. Calls and emails only happen when the founder ticks the boxes. */
function ContactFields({ contact, onChange, errors }: {
  contact: { email: string; phone: string; call_opt_in: boolean; email_opt_in: boolean };
  onChange: (c: { email: string; phone: string; call_opt_in: boolean; email_opt_in: boolean }) => void;
  errors: { email?: string; phone?: string };
}) {
  const set = (patch: Partial<typeof contact>) => onChange({ ...contact, ...patch });
  return (
    <fieldset className="mt-8 border-t border-rule pt-6">
      <legend className="sr-only">Contact details (optional)</legend>
      <p className="font-semibold">Contact details <span className="font-medium text-soft">(optional)</span></p>
      <p className="mt-1 text-13 text-soft">Your CEO agent can call you when a document waits for approval, and email you the document.</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <label className="block font-semibold">Email
          <input className="field" type="email" inputMode="email" autoComplete="email" maxLength={254} placeholder="name@example.com"
            aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "email-error" : undefined}
            value={contact.email} onChange={(e) => set({ email: e.target.value, email_opt_in: e.target.value.trim() ? contact.email_opt_in : false })} />
          {errors.email && <span id="email-error" className="mt-1 block text-13 font-semibold text-flag">{errors.email}</span>}
        </label>
        <label className="block font-semibold">Mobile number
          <input className="field" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="98765 43210"
            aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? "phone-error" : undefined}
            value={contact.phone} onChange={(e) => set({ phone: e.target.value, call_opt_in: e.target.value.trim() ? contact.call_opt_in : false })} />
          {errors.phone && <span id="phone-error" className="mt-1 block text-13 font-semibold text-flag">{errors.phone}</span>}
        </label>
      </div>
      <div className="mt-5 grid gap-3">
        <label className={`flex items-start gap-3 ${contact.phone.trim() ? "" : "opacity-55"}`}>
          <input type="checkbox" className="switch mt-0.5" checked={contact.call_opt_in} disabled={!contact.phone.trim()} onChange={(e) => set({ call_opt_in: e.target.checked })} />
          <span><span className="block font-semibold">Call me when approvals wait</span>
            <span className="block text-13 text-soft">{contact.phone.trim() ? "Only this number is called. You can change it later in Calls." : "Add your mobile number first."}</span></span>
        </label>
        <label className={`flex items-start gap-3 ${contact.email.trim() ? "" : "opacity-55"}`}>
          <input type="checkbox" className="switch mt-0.5" checked={contact.email_opt_in} disabled={!contact.email.trim()} onChange={(e) => set({ email_opt_in: e.target.checked })} />
          <span><span className="block font-semibold">Email me documents for approval</span>
            <span className="block text-13 text-soft">{contact.email.trim() ? "One email per document, with a link to open it." : "Add your email first."}</span></span>
        </label>
      </div>
    </fieldset>
  );
}

const NO_CONTACT = { email: "", phone: "", call_opt_in: false, email_opt_in: false };

const BLANK: CompanyInput = { name: "", founder_name: "", idea: "", sector: "food", city: "", state: "Tamil Nadu", team_size: 1, budget_inr: 100000 };

export function Onboarding() {
  const [input, setInput] = useState(BLANK);
  const [contact, setContact] = useState(NO_CONTACT);
  const [errors, setErrors] = useState<{ email?: string; phone?: string }>({});
  const create = useAction(api.createCompany);
  const sample = useAction(api.openSample);
  const notify = useUi((s) => s.notify);
  const navigate = useNavigate();
  const openFile = useCurrentFile((s) => s.open);

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <div className="w-full max-w-[720px] px-5 py-10 sm:px-12 lg:justify-self-end lg:py-14">
        <Logo size={34} className="mb-10 text-ink" />
        <h1 className="text-36 sm:text-48">Open your company file</h1>
        <p className="mt-4 max-w-[52ch] text-17 text-soft">
          Tell us the idea. Your departments write the plans, find the rules and prepare the pitch. Nothing moves forward until you approve it.
        </p>
        <form className="mt-9" onSubmit={async (e) => {
          e.preventDefault();
          if (!input.idea.trim()) return notify("Describe your idea in one line first.");
          const email = cleanEmail(contact.email), phone = cleanMobile(contact.phone);
          const found = { email: email === null ? EMAIL_ERROR : undefined, phone: phone === null ? MOBILE_ERROR : undefined };
          setErrors(found);
          if (found.email || found.phone) return notify(found.email ?? found.phone!);
          openFile((await create.run({ ...cleanInput(input), email: email || undefined, phone: phone || undefined,
            call_opt_in: Boolean(phone) && contact.call_opt_in, email_opt_in: Boolean(email) && contact.email_opt_in })).id);
          navigate("/");
        }}>
          <CompanyFields input={input} onChange={setInput} />
          <ContactFields contact={contact} onChange={(c) => { setContact(c); setErrors({}); }} errors={errors} />
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <button className="btn btn-stamp px-7 text-17" disabled={create.busy}>{create.busy ? "Opening" : "Open the file"}</button>
            <button type="button" className="link min-h-11" onClick={async () => { openFile((await sample.run()).id); navigate("/"); }}>Look at a sample file first</button>
          </div>
        </form>
      </div>
      <div className="on-frame px-6 py-10 sm:px-14 lg:py-14">
        <div className="mx-auto max-w-[440px] lg:sticky lg:top-10">
          <div aria-hidden="true"><FileCover input={input} /></div>
        </div>
      </div>
    </main>
  );
}
