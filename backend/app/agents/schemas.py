"""Pydantic models for each agent's JSON reply (AGENT_PROMPTS.md). Missing optional parts default to empty,
so a reply is rejected only when it is not the right shape at all."""
from typing import Literal

from pydantic import BaseModel, Field


class Loose(BaseModel):
    model_config = {"extra": "ignore"}


class WhyHow(Loose):
    why: str
    how: list[str] = Field(min_length=1)
    boardroom_message: str = ""


class LeanCanvas(Loose):
    problem: list[str] = []
    customer_segments: list[str] = []
    unique_value: str = ""
    solution: list[str] = []
    channels: list[str] = []
    revenue_streams: list[str] = []
    cost_structure: list[str] = []
    key_metrics: list[str] = []
    unfair_advantage: str = ""


class Icp(Loose):
    name: str = ""
    age_range: str = ""
    location: str = ""
    income_band: str = ""
    habits: list[str] = []
    pain_points: list[str] = []
    where_to_reach: list[str] = []


class Competitor(Loose):
    type: str
    strength: str = ""
    gap_we_fill: str = ""


class StrategyOutput(Loose):
    lean_canvas: LeanCanvas
    icp: Icp = Icp()
    competitors: list[Competitor] = []
    revenue_model: str = ""
    validation_questions: list[str] = []


class StrategyReply(WhyHow):
    output: StrategyOutput


class CompanyType(Loose):
    type: str = ""
    reasons: list[str] = []
    alternatives: list[dict[str, str]] = []
    cites: list[str] = []


class ChecklistStep(Loose):
    order: int = 0
    step: str
    what_you_need: list[str] = []
    where: str = ""
    approx_time: str = ""
    cites: list[str] = []


class CalendarItem(Loose):
    item: str
    frequency: str = ""
    cites: list[str] = []


class Risk(Loose):
    item: str
    risk: str = ""
    cites: list[str] = []


class ComplianceOutput(Loose):
    recommended_company_type: CompanyType = CompanyType()
    checklist: list[ChecklistStep] = []
    annual_calendar: list[CalendarItem] = []
    privacy_policy_draft: str = ""
    risks_if_skipped: list[Risk] = []
    gaps: list[str] = []


class ComplianceReply(WhyHow):
    output: ComplianceOutput


class BrandBrief(Loose):
    positioning_statement: str = ""
    brand_personality: list[str] = []
    tone_of_voice: str = ""
    tagline_options: list[str] = []
    name_ideas: list[str] = []


class LandingSection(Loose):
    title: str = ""
    body: str = ""


class LandingPage(Loose):
    headline: str
    subheadline: str = ""
    sections: list[LandingSection] = []
    primary_cta: str = ""


class Channel(Loose):
    channel: str
    why: str = ""
    budget_share_percent: float = 0


class ContentDay(Loose):
    day: int
    platform: str = ""
    idea: str = ""
    format: str = ""


class Email(Loose):
    subject: str
    body: str = ""


class MarketingOutput(Loose):
    brand_brief: BrandBrief
    landing_page: LandingPage
    channels: list[Channel] = []
    content_plan_30_days: list[ContentDay] = []
    launch_emails: list[Email] = []


class MarketingReply(WhyHow):
    output: MarketingOutput


class SlideOut(Loose):
    n: int
    title: str
    headline: str
    bullets: list[str] = []
    visual_suggestion: str = ""
    speaker_notes: str = ""
    why_this_slide: str = ""


class Colour(Loose):
    name: str
    hex: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")


class ImagePrompt(Loose):
    kind: str
    prompt: str


class PitchOutput(Loose):
    slides: list[SlideOut] = Field(min_length=5)
    elevator_pitch: str
    one_pager: str = ""
    report_outline: list[str] = []
    deck_tool_prompt: str = ""
    brand_palette: list[Colour] = []
    font_suggestion: dict[str, str] = {}
    image_prompts: list[ImagePrompt] = []


class PitchReply(WhyHow):
    output: PitchOutput


class SchemeMatch(Loose):
    scheme: str
    status: Literal["likely eligible", "check eligibility", "not eligible"]
    why: str = ""
    benefits: str = ""
    next_step: str = ""
    cites: list[str] = []


class SchemeReply(Loose):
    matches: list[SchemeMatch]
    boardroom_message: str = ""


class Reaction(Loose):
    kind: Literal["flag", "note"]
    text: str


class CeoStage(Loose):
    key: str
    goal: str
    focus: list[str] = []


class CeoReply(Loose):
    business_summary: str
    welcome_note: str
    stages: list[CeoStage]
    risks_to_watch: list[str] = []


class PersonaOut(Loose):
    name: str
    age: int
    city: str = ""
    occupation: str = ""
    attitude: str = ""
    one_line_bio: str = ""


class PersonaList(Loose):
    personas: list[PersonaOut] = Field(min_length=1)


class PersonaAnswer(Loose):
    answer: str
    would_buy: Literal["yes", "maybe", "no"]
    main_reason: str = ""
    suggestion: str = ""


class InvestorAsk(Loose):
    investor: str
    question: str


class InvestorScore(Loose):
    scores: dict[str, float]
    overall: float
    verdict: str
    top_strengths: list[str] = []
    top_fixes: list[str] = []
    feedback_for_pitch_agent: list[str] = []


class ChatReply(Loose):
    answer: str
    cites: list[str] = []
    confidence: str = "low"
