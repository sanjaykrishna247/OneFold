"""CompanyContext: the shared memory every agent reads. Each agent gets only the parts it needs."""
from dataclasses import dataclass, field
from typing import Any

from ..models import AgentMessage, Company, FounderNote, Output, Stage

NOTES_BUDGET = 1500  # characters of founder notes in one prompt


def block_text(block: dict[str, Any]) -> str:
    kind = block.get("type")
    if kind in ("heading", "text"):
        return block.get("text", "")
    if kind == "list":
        return "; ".join(block.get("items", []))
    if kind == "steps":
        return "; ".join(f"{s['title']}: {s['detail']}" for s in block.get("items", []))
    if kind == "canvas":
        return "; ".join(f"{c['title']}: {', '.join(c['items'])}" for c in block.get("cells", []))
    if kind == "table":
        return "; ".join(" / ".join(r) for r in block.get("rows", []))
    return ""


def summarise(output: Output, limit: int = 900) -> str:
    body = " ".join(block_text(b) for b in output.content.get("blocks", []))
    return f"{output.title}: {body}"[:limit]


def notes_section(notes: list[FounderNote], budget: int = NOTES_BUDGET) -> str:
    if not notes:
        return ""
    lines: list[str] = []
    used = 0
    for note in notes:
        line = f"- {f'[{note.tag}] ' if note.tag else ''}{note.text}"
        if lines and used + len(line) > budget:
            break
        lines.append(line[:budget])
        used += len(line) + 1
    hidden = len(notes) - len(lines)
    tail = f"\n... {hidden} older notes not shown" if hidden else ""
    return ("\nFounder notes (newest first; follow them in new work, they do not change approved documents):\n"
            + "\n".join(lines) + tail)


@dataclass
class CompanyContext:
    company: Company
    stages: list[Stage]
    outputs: list[Output]
    messages: list[AgentMessage] = field(default_factory=list)
    notes: list[FounderNote] = field(default_factory=list)  # active notes, newest first

    def profile(self) -> str:
        c = self.company
        return (f"Company: {c.name}. Founder: {c.founder_name}. Idea: {c.idea}. Business type: "
                f"{'food D2C brand' if c.sector == 'food' else 'tech startup (private limited)'}. Location: {c.city}, {c.state}, India. "
                f"Team size: {c.team_size}. Budget to start: INR {c.budget_inr}." + self.founder_notes())

    def founder_notes(self) -> str:
        """The "Founder notes" section of every prompt: active notes, newest first, at most ~1500 characters.
        Notes shape future work and new versions; they never change a document that is already approved."""
        return notes_section(self.notes)

    def approved(self, *agents: str) -> list[Output]:
        return [o for o in self.outputs if o.approval == "approved" and (not agents or o.agent in agents)]

    def approved_summary(self, *agents: str) -> str:
        return "\n".join(summarise(o) for o in self.approved(*agents)) or "(nothing approved yet)"

    def stage_focus(self, key: str) -> str:
        stage = next((s for s in self.stages if s.key == key), None)
        return f"{stage.goal}. {' '.join(stage.focus)}" if stage else ""

    def panel_feedback(self) -> str:
        said = [m.text for m in self.messages if m.agent == "customer_panel"]
        return "\n".join(said[-6:]) or "(none yet)"

    def for_agent(self, name: str, **extra: Any) -> dict[str, Any]:
        """Prompt values for one agent (AGENT_PROMPTS.md placeholders)."""
        feedback = extra.pop("feedback", "") or "(none)"
        base = {"company_profile": self.profile()}
        if name == "strategy":
            active = next((s.key for s in self.stages if s.status == "active"), "idea")
            fb = feedback if active == "idea" else f"{feedback}\nCustomer panel said:\n{self.panel_feedback()}"
            return {**base, "stage_focus": self.stage_focus(active), "feedback": fb, **extra}
        if name == "compliance":
            return {**base, "strategy_summary": self.approved_summary("strategy"), **extra}
        if name == "marketing":
            return {**base, "strategy_summary": self.approved_summary("strategy"), "persona_feedback": self.panel_feedback(),
                    "feedback": feedback, **extra}
        if name == "pitch":
            return {"full_context_summary": f"{self.profile()}\n{self.approved_summary()}", "schemes_summary": self.approved_summary("scheme_matcher"),
                    "investor_feedback": feedback, **extra}
        if name == "scheme_matcher":
            return {**base, **extra}
        return {**base, **extra}
