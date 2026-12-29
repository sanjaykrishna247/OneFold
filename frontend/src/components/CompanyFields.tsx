import type { CompanyInput, Sector } from "../api/types";
import { formatInr } from "../lib/format";
import { Icon } from "./Icon";

const SECTORS: [Sector, string, string][] = [["food", "Food brand", "Sold direct to customers"], ["tech", "Tech startup", "Software or an app"]];

/** The company's details. Used when opening a file and when changing it later. */
export function CompanyFields({ input, onChange, lockSector = false }: { input: CompanyInput; onChange: (next: CompanyInput) => void; lockSector?: boolean }) {
  const set = <K extends keyof CompanyInput>(key: K, value: CompanyInput[K]) => onChange({ ...input, [key]: value });
  const text = (key: "name" | "founder_name" | "city" | "state", label: string, autoComplete = "off") => (
    <label className="block font-semibold">{label}
      <input className="field" required pattern=".*\S.*" title="Please fill this in" maxLength={60} autoComplete={autoComplete} value={input[key]} onChange={(e) => set(key, e.target.value)} />
    </label>
  );
  return (
    <div className="grid gap-6">
      <label className="block font-semibold">What do you want to build?
        <textarea className="field resize-none" required rows={2} maxLength={140} value={input.idea} onChange={(e) => set("idea", e.target.value)} placeholder="For example: simple billing for small shops" />
        <span className="text-13 font-medium text-soft">One short line. It appears in your documents. {140 - input.idea.length} letters left.</span>
      </label>
      <div className="grid gap-6 sm:grid-cols-2">{text("name", "Working name")}{text("founder_name", "Your name", "given-name")}</div>
      {!lockSector && (
        <fieldset>
          <legend className="mb-1.5 font-semibold">What kind of business is it?</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {SECTORS.map(([value, label, detail]) => (
              <label key={value} className="choice">
                <input type="radio" name="sector" checked={input.sector === value} onChange={() => set("sector", value)} />
                <Icon name={value} size={28} />
                <span><span className="block text-17 font-semibold">{label}</span><span className="text-soft">{detail}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        {text("city", "City", "address-level2")}{text("state", "State", "address-level1")}
        <label className="block font-semibold">People in the team
          <input className="field" type="number" required min={1} max={500} value={input.team_size || ""} onChange={(e) => set("team_size", e.target.valueAsNumber || 0)} />
        </label>
        <label className="block font-semibold">Budget to start, in rupees
          <input className="field" type="number" required min={0} step="any" value={Number.isNaN(input.budget_inr) ? "" : input.budget_inr} onChange={(e) => set("budget_inr", e.target.valueAsNumber)} />
          <span className="text-13 font-medium text-soft">{Number.isNaN(input.budget_inr) ? "Enter 0 if you have not set one" : formatInr(input.budget_inr)}</span>
        </label>
      </div>
    </div>
  );
}

export const cleanInput = (c: CompanyInput): CompanyInput => ({
  ...c, name: c.name.trim(), founder_name: c.founder_name.trim(), city: c.city.trim(), state: c.state.trim(), idea: c.idea.trim().replace(/[.\s]+$/, ""),
});
