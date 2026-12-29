"""Tool name -> Tool. One module per tool in this folder; each defines TOOL."""
from . import (ask_customer_panel, calculate, fetch_official_page, file_document_version, generate_image, get_company_profile,
               get_document, get_stage_status, list_pending_documents, map_official_site, match_schemes, official_search,
               route_to_agent, save_to_knowledge, schedule_callback, search_company_memory, search_knowledge, web_search)
from .base import Tool

_MODULES = (ask_customer_panel, calculate, fetch_official_page, file_document_version, generate_image, get_company_profile,
            get_document, get_stage_status, list_pending_documents, map_official_site, match_schemes, official_search,
            route_to_agent, save_to_knowledge, schedule_callback, search_company_memory, search_knowledge, web_search)

REGISTRY: dict[str, Tool] = {m.TOOL.name: m.TOOL for m in _MODULES}


def specs_for(agent: str) -> list[dict]:
    from .permissions import allowed
    return [REGISTRY[name].spec() for name in allowed(agent) if name in REGISTRY]
