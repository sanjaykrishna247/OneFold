"""Loads the system prompts from AGENT_PROMPTS.md, so the prompts stay readable in one place."""
import re
from functools import lru_cache

from .config import settings


@lru_cache
def _sections() -> tuple[str, dict[int, str]]:
    text = settings.PROMPTS_FILE.read_text(encoding="utf-8")
    shared = re.search(r"<<<SHARED_RULES\n(.*?)SHARED_RULES>>>", text, re.S)
    blocks: dict[int, str] = {}
    for match in re.finditer(r"^## (\d+)\. .*?<<<SYSTEM\n(.*?)SYSTEM>>>", text, re.S | re.M):
        blocks[int(match.group(1))] = match.group(2).strip()
    return (shared.group(1).strip() if shared else ""), blocks


def system_prompt(number: int, shared_rules: bool = True, **values: object) -> str:
    """Prompt `number` from AGENT_PROMPTS.md with {placeholders} filled and (unless shared_rules=False) the shared rules appended."""
    shared, blocks = _sections()
    text = blocks[number]
    for key, value in values.items():
        text = text.replace("{" + key + "}", str(value))
    text = re.sub(r"\s+# .*$", "", text, flags=re.M)  # drop inline comments meant for developers
    return f"{text}\n\n{shared}" if shared_rules else text


PROMPT = {"ceo": 1, "strategy": 2, "compliance": 3, "marketing": 4, "pitch": 5, "persona_generate": 6,
          "persona_answer": 7, "investor": 8, "scheme_matcher": 9, "reaction": 10, "chat": 11, "boardroom_reply": 14, "boardroom_router": 15, "note_check": 16,
          "tool_use": 17, "source_research": 18}
