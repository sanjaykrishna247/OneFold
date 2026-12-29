"""Customer panel (prompts 6 and 7).
generate(): makes five personas from the approved first-customer profile.
answer(): each persona answers a question in character, with the fast model."""
from .base import BaseAgent
from .schemas import PersonaAnswer, PersonaList


class PersonaGenerator(BaseAgent):
    name = "customer_panel"
    prompt = 6

    async def generate(self, icp: str, business_summary: str, n: int = 5) -> list[dict]:
        r = await self.ask(PersonaList, n=n, icp=icp, business_summary=business_summary)
        return [{"name": p.name, "age": p.age, "context": p.one_line_bio or f"{p.occupation}, {p.city}".strip(", ")} for p in r.personas[:n]]


class PersonaVoice(BaseAgent):
    name = "customer_panel"
    prompt = 7
    fast = True

    async def answer(self, persona: dict, business_summary: str, question: str) -> PersonaAnswer:
        return await self.ask(PersonaAnswer, persona_name=persona["name"], persona_bio=f"{persona['age']}, {persona['context']}",
                              business_summary=business_summary, question=question)
