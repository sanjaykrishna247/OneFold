import type { AgentKey } from "../api/types";
import type { IconName } from "../components/Icon";

/** Each department's name, colour and icon. The icon sits in a tinted circle of that colour. */
export const AGENTS: Record<AgentKey, { name: string; initial: string; color: string; icon: IconName }> = {
  ceo: { name: "CEO", initial: "C", color: "var(--ink)", icon: "crown" },
  strategy: { name: "Planner", initial: "P", color: "var(--stamp)", icon: "target" },
  compliance: { name: "Legal", initial: "L", color: "var(--seal)", icon: "scales" },
  marketing: { name: "Marketing", initial: "M", color: "var(--marketing)", icon: "megaphone" },
  pitch: { name: "Pitch", initial: "P", color: "var(--pitch)", icon: "pitch" },
  scheme_matcher: { name: "Schemes", initial: "G", color: "var(--brass)", icon: "schemes" },
  customer_panel: { name: "Customers", initial: "U", color: "#2F5D8A", icon: "people" },
  investor_panel: { name: "Investors", initial: "I", color: "#1E6B6B", icon: "growth" },
  founder: { name: "You", initial: "Y", color: "var(--stamp)", icon: "person" },
  system: { name: "Minutes", initial: "M", color: "var(--rule-strong)", icon: "boardroom" },
};
