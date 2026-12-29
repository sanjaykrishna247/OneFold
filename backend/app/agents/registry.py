"""Which agent writes each document, and in which task. One call can file several documents."""
from .compliance import ComplianceAgent
from .investor_panel import InvestorPanelAgent
from .marketing import MarketingAgent
from .pitch import PitchAgent
from .scheme_matcher import SchemeMatcherAgent
from .strategy import StrategyAgent

AGENTS = {"strategy": StrategyAgent(), "compliance": ComplianceAgent(), "marketing": MarketingAgent(), "pitch": PitchAgent(),
          "scheme_matcher": SchemeMatcherAgent(), "investor_panel": InvestorPanelAgent()}

WRITER = {
    "lean-canvas": ("strategy", "canvas"), "positioning": ("strategy", "revision"),
    "registration": ("compliance", "company_type_and_registration"),
    "calendar": ("compliance", "annual_compliance_and_privacy"), "privacy": ("compliance", "annual_compliance_and_privacy"),
    "brand-brief": ("marketing", "launch"), "landing-copy": ("marketing", "launch"), "launch-plan": ("marketing", "launch"),
    "pitch-kit": ("pitch", "kit"), "scheme-report": ("scheme_matcher", "match"), "investor-review": ("investor_panel", "review"),
}

NAMES = {"ceo": "CEO", "strategy": "Planner", "compliance": "Legal", "marketing": "Marketing", "pitch": "Pitch",
         "customer_panel": "Customer panel", "investor_panel": "Investor panel", "scheme_matcher": "Scheme matcher", "founder": "Founder"}
