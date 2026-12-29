"""Who answers a Boardroom message. Pure functions, no database and no LLM, so every rule is easy to test.

Order (docs/boardroom.md):
1. @mentions, from chips the page sends or "@agent" typed in the text. The first one answers; the rest are
   listed as "also mentioned". "@CEO ask marketing ...", "@Marketing ask legal ..." and
   "@Marketing ask @Legal ..." are hand-offs: the department asked answers, after the first one puts the question to it.
2. Plain words at the start: "ask marketing ...", "compliance, ...", "marketing: ...", "tell the pitch agent ...",
   with aliases such as "mktg", "legal", "investors", "customers".
3. Nobody named: the CEO picks with one small LLM call (orchestrator/messages.py).
An unknown @name, or a mention with nothing after it, gets a fixed answer here and never reaches the LLM."""
import re
from dataclasses import dataclass, field

# The seats at the table, in order, plus Schemes (reachable by name, no seat of its own).
SEATS = ["ceo", "strategy", "compliance", "marketing", "pitch", "customer_panel", "investor_panel"]
LABEL = {"ceo": "CEO", "strategy": "Planner", "compliance": "Compliance", "marketing": "Marketing", "pitch": "Pitch",
         "customer_panel": "Customer panel", "investor_panel": "Investor panel", "scheme_matcher": "Schemes"}

ALIASES: dict[str, list[str]] = {
    "ceo": ["ceo", "chief executive", "boss"],
    "strategy": ["planner", "planning", "strategy", "strategist", "strat"],
    "compliance": ["compliance", "legal and compliance", "legal", "lawyer", "law"],
    "marketing": ["marketing", "mktg", "marketer", "marketers"],
    "pitch": ["pitch"],
    "customer_panel": ["customer panel", "customer_panel", "customerpanel", "customers", "customer", "buyers"],
    "investor_panel": ["investor panel", "investor_panel", "investorpanel", "investors", "investor"],
    "scheme_matcher": ["scheme matcher", "scheme_matcher", "schemes", "scheme", "grants"],
}
# Longest first, so "customer panel" wins over "customer".
_ALIAS_LIST = sorted(((a, key) for key, names in ALIASES.items() for a in names), key=lambda x: -len(x[0]))
_ALIAS_RX = "|".join(re.escape(a) for a, _ in _ALIAS_LIST)
_SUFFIX = r"(?:\s+(?:agent|team|department|dept|people|head|desk))?"

MENTION = re.compile(r"(?<![\w.])@([\w][\w-]*(?:[ _](?:panel|matcher))?)", re.I)
ASK = re.compile(rf"^\s*(?:(?:hey|hi|ok|okay|please)[\s,]+)?(?:ask|tell|get|have|check with)\s+(?:the\s+|our\s+)?({_ALIAS_RX}){_SUFFIX}\b"
                 rf"[\s,:\-]*(?:(?:to|whether|if|about)\s+)?(.*)$", re.I | re.S)
# "ask whether ...", left behind when the department asked was an @mention that take_mentions removed.
ASK_VERB = re.compile(r"^\s*(?:please\s+)?(?:ask|tell|get|have|check with)\b[\s,:\-]*(?:(?:to|whether|if|about)\s+)?(.*)$", re.I | re.S)
ADDRESS = re.compile(rf"^\s*({_ALIAS_RX}){_SUFFIX}\s*[,:\-]\s*(.*)$", re.I | re.S)


def agent_for(name: str) -> str | None:
    name = re.sub(r"\s+", " ", name.strip().lower().replace("_", " "))
    return next((key for alias, key in _ALIAS_LIST if alias.replace("_", " ") == name), None)


@dataclass
class Route:
    """The decision for one message. `answer` set means a fixed reply, with no LLM call."""
    agent: str | None = None          # who answers; None = the CEO picks
    text: str = ""                    # the message without the mention
    also: list[str] = field(default_factory=list)
    handoff_from: str | None = None
    answer: str | None = None
    unknown: list[str] = field(default_factory=list)


def take_mentions(text: str) -> tuple[list[str], list[str], str]:
    """Finds @mentions. Returns (known agents in order, unknown names, the text with every mention removed).
    "@customer panel" and "@customers" both work; an email address is not a mention."""
    known: list[str] = []
    unknown: list[str] = []

    def swap(match: re.Match[str]) -> str:
        raw = match.group(1)
        key = agent_for(raw) or agent_for(raw.split()[0].split("_")[0])
        if key:
            if key not in known:
                known.append(key)
            tail = raw[len(raw.split()[0]):] if agent_for(raw) is None and " " in raw else ""
            return tail
        unknown.append(raw.split()[0])
        return ""

    rest = MENTION.sub(swap, text)
    return known, unknown, tidy(rest)


def tidy(text: str) -> str:
    return re.sub(r"^[\s,:;\-–]+", "", re.sub(r"[ \t]{2,}", " ", text)).strip()


def plain_words(text: str) -> tuple[str | None, str]:
    """"ask marketing to ...", "legal: ...", "tell the pitch agent ..." -> (agent, the rest)."""
    for rx in (ASK, ADDRESS):
        m = rx.match(text)
        if m:
            key = agent_for(m.group(1))
            if key:
                return key, tidy(m.group(2))
    return None, text


def is_empty(text: str) -> bool:
    return not re.sub(r"[\W_]+", "", text)


def unknown_answer(name: str) -> str:
    return f"There's no {name[:1].upper()}{name[1:]} agent yet. Try @Planner or @CEO."


def route(text: str, chips: list[str] | None = None) -> Route:
    """Applies the order in the module docstring. Never calls the LLM."""
    named, unknown, rest = take_mentions(text)
    agents = list(dict.fromkeys([c for c in (chips or []) if c in LABEL] + named))
    if not agents:
        if unknown:
            return Route(answer=unknown_answer(unknown[0]), unknown=unknown, text=rest)
        agent, rest = plain_words(text)
        if agent is None:
            return Route(text=text.strip())
        agents = [agent]
    first, also, handoff = agents[0], agents[1:], None
    target, after = plain_words(rest)
    verb = ASK_VERB.match(rest)
    if target and target != first:
        first, rest, handoff = target, after, first
    elif len(agents) > 1 and verb:
        first, rest, handoff = agents[1], tidy(verb.group(1)), agents[0]
    if handoff:
        also = [a for a in also if a not in (first, handoff)]
    if is_empty(rest):
        return Route(agent=first, answer=f"What should I ask {LABEL[first]}?", also=also, unknown=unknown)
    return Route(agent=first, text=rest, also=also, handoff_from=handoff, unknown=unknown)


# ---- What kind of message is it ----

CHANGE = re.compile(r"\b(rewrite|re-write|change|update|edit|revise|redo|rework|shorten|tweak|reword|replace|improve|fix)\b"
                    r"|\bmake (?:it|the|this|that|them|our|my)\b", re.I)
DETAIL = re.compile(r"\b(in detail|detailed|elaborate|step by step|explain fully|full details?|long answer|more detail)\b", re.I)
FACT = re.compile(r"^(?!.*\?\s*$)(?=.*\b(our|my|we|i)\b).*\b(is|are|was|have|has|only|will|won't|can't|cannot|don't|budget|lakh|crore)\b", re.I | re.S)
QUESTIONISH = re.compile(r"^\s*(what|how|why|can|could|should|would|will|is|are|do|does|did|when|where|which|who)\b", re.I)


def is_change_request(text: str) -> bool:
    return bool(CHANGE.search(text))


def wants_detail(text: str) -> bool:
    return bool(DETAIL.search(text))


def is_lasting_fact(text: str) -> bool:
    """"Our budget is 2 lakh" reads like something to remember: the reply offers "Save as note"."""
    return bool(FACT.search(text)) and not is_change_request(text) and not QUESTIONISH.match(text)


# Words that point at one document, from its title and what is inside it.
DOC_WORDS: dict[str, list[str]] = {
    "lean-canvas": ["lean canvas", "canvas", "business model", "first customer"],
    "positioning": ["positioning", "position"],
    "registration": ["registration checklist", "registration", "company type", "register"],
    "calendar": ["compliance calendar", "yearly calendar", "annual", "calendar", "filings"],
    "privacy": ["privacy policy", "privacy"],
    "brand-brief": ["brand brief", "brand", "tagline", "taglines", "tone of voice", "colours", "colors"],
    "landing-copy": ["landing page", "landing", "website", "homepage", "web page", "headline"],
    "launch-plan": ["launch plan", "30-day", "30 day", "content plan", "posting plan", "posts"],
    "pitch-kit": ["pitch kit", "pitch deck", "deck", "slides", "elevator pitch"],
    "scheme-report": ["scheme shortlist", "schemes list", "scheme list", "shortlist"],
    "investor-review": ["investor review", "investor panel review"],
}


def documents_named(text: str, kinds: list[str] | None = None) -> list[str]:
    """Document kinds the text points at, best match first. Ties come back together, so the caller can ask which."""
    lower = text.lower()
    scores: dict[str, int] = {}
    for kind, phrases in DOC_WORDS.items():
        if kinds is not None and kind not in kinds:
            continue
        best = max((len(p) for p in phrases if re.search(rf"\b{re.escape(p)}\b", lower)), default=0)
        if best:
            scores[kind] = best
    if not scores:
        return []
    top = max(scores.values())
    return [k for k, v in scores.items() if v == top]


def words_limit(text: str) -> int:
    return 350 if wants_detail(text) else 150


def trim_words(text: str, limit: int) -> str:
    """Cuts a reply to `limit` words, at the end of a sentence when one is close."""
    parts = text.split()
    if len(parts) <= limit:
        return text.strip()
    cut = " ".join(parts[:limit])
    end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    return cut[:end + 1] if end > len(cut) * 0.6 else cut.rstrip(",;:") + "…"
