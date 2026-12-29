"""Scheme Matcher rules used without the AI, and the scheme list seeded into the schemes table."""
from typing import Any

SCHEMES = [
    {"id": "startuptn", "name": "StartupTN programmes", "authority": "Government of Tamil Nadu",
     "eligibility": {"state": "Tamil Nadu"}, "benefits": "Listed on the StartupTN site. Verify amounts on the official portal.",
     "source_url": "https://startuptn.in"},
    {"id": "seedfund", "name": "Startup India Seed Fund", "authority": "Government of India",
     "eligibility": {"needs": "startup recognition"}, "benefits": "Early-stage funding through approved incubators. Verify amounts on the official portal.",
     "source_url": "https://seedfund.startupindia.gov.in"},
    {"id": "msme", "name": "MSME support through Udyam", "authority": "Ministry of MSME",
     "eligibility": {"needs": "Udyam registration"}, "benefits": "Support for small enterprises. Verify what applies to you on the official portal.",
     "source_url": "https://udyamregistration.gov.in"},
]


def match(company: Any) -> list[dict[str, Any]]:
    local = company.state.strip().lower() == "tamil nadu"
    return [
        {"id": "startuptn", "scheme": "StartupTN programmes", "authority": "Government of Tamil Nadu",
         "status": "likely eligible" if local else "not eligible",
         "why": (f"You are based in {company.city}, Tamil Nadu. Programmes open and close through the year, so confirm what is open now."
                 if local else f"StartupTN supports startups in Tamil Nadu, and your file says {company.state}. Look for your own state's startup mission."),
         "benefits": SCHEMES[0]["benefits"],
         "next_step": "Create a StartupTN profile and look for open calls." if local else f"Find the startup mission for {company.state}.",
         "cites": ["startuptn"]},
        {"id": "seedfund", "scheme": "Startup India Seed Fund", "authority": "Government of India", "status": "check eligibility",
         "why": "The scheme is aimed at early-stage startups. Check the conditions on recognition and company age.",
         "benefits": SCHEMES[1]["benefits"], "next_step": "Apply for startup recognition first, then pick an incubator near you.",
         "cites": ["seedfund", "dpiit"]},
        {"id": "msme", "scheme": "MSME support through Udyam", "authority": "Ministry of MSME", "status": "check eligibility",
         "why": f"A business with a team of {company.team_size} may qualify once it has a Udyam registration.",
         "benefits": SCHEMES[2]["benefits"], "next_step": "Finish the Udyam step in your registration checklist.", "cites": ["udyam"]},
    ]
