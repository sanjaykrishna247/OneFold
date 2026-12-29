import type { PersonaAnswer } from "../api/types";

const BUY = { yes: ["Would buy", "text-seal"], maybe: ["Might buy", "text-soft"], no: ["Would not buy", "text-flag"] } as const;

export function PersonaCard({ item }: { item: PersonaAnswer }) {
  const [label, color] = BUY[item.would_buy];
  return (
    <li className="grid gap-x-8 gap-y-2 border-b border-rule py-6 last:border-0 sm:grid-cols-[200px_1fr]">
      <div>
        <p className="text-17 font-semibold">{item.persona.name}, {item.persona.age}</p>
        <p className="text-soft">{item.persona.context}</p>
      </div>
      <div><p className="font-doc text-17 leading-[1.6]">“{item.answer}”</p><p className={`mt-1 font-semibold ${color}`}>{label}</p></div>
    </li>
  );
}
