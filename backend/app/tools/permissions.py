"""Which tools each agent may use (the allowlist). Anything not listed here is refused, whatever the model asks for.

No agent has a tool to approve a document, send an email, place a call directly, delete data or read another
company's data. Those tools do not exist, so they cannot be granted by mistake."""

ALLOWLIST: dict[str, tuple[str, ...]] = {
    "ceo": ("list_pending_documents", "get_company_profile", "get_stage_status", "route_to_agent", "schedule_callback",
            "search_company_memory"),
    "strategy": ("search_knowledge", "search_company_memory", "ask_customer_panel", "calculate", "web_search",
                 "file_document_version"),
    "compliance": ("search_knowledge", "get_company_profile", "official_search", "fetch_official_page", "map_official_site",
                   "save_to_knowledge", "file_document_version"),
    "marketing": ("search_knowledge", "search_company_memory", "ask_customer_panel", "generate_image", "web_search",
                  "file_document_version"),
    "pitch": ("get_document", "search_company_memory", "generate_image", "calculate", "match_schemes", "file_document_version"),
    "customer_panel": ("get_document", "search_knowledge"),
    "investor_panel": ("get_document", "calculate", "search_knowledge"),
    "scheme_matcher": ("search_knowledge", "get_company_profile", "official_search", "fetch_official_page", "save_to_knowledge"),
}

#: Agents whose legal or scheme answers must come from saved or official sources, with citations.
SOURCE_BOUND = ("compliance", "scheme_matcher")

#: Tools that spend Firecrawl credits on official sites. Source-bound agents must search_knowledge first.
OFFICIAL_TOOLS = ("official_search", "fetch_official_page", "map_official_site")


def allowed(agent: str) -> tuple[str, ...]:
    return ALLOWLIST.get(agent, ())
