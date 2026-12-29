"""Request bodies for the API."""
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class CompanyIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    founder_name: str = Field(min_length=1, max_length=60)
    idea: str = Field(min_length=3, max_length=160)
    sector: Literal["tech", "food"]
    city: str = Field(min_length=1, max_length=60)
    state: str = Field(min_length=1, max_length=60)
    team_size: int = Field(ge=1, le=500)
    budget_inr: int = Field(ge=0, le=10_000_000_000)

    @field_validator("name", "founder_name", "city", "state", "idea")
    @classmethod
    def strip(cls, value: str, info) -> str:
        value = value.strip()
        if info.field_name == "idea":
            value = value.rstrip(". ")  # the idea is placed inside sentences
        if not value:
            raise ValueError("Please fill this in.")
        return value



class NewCompanyIn(CompanyIn):
    """The onboarding form: the company plus optional contact details and the two opt-ins (off by default).
    The email and mobile are checked in the route, so the founder gets one plain message per field."""
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=24)
    call_opt_in: bool = False
    email_opt_in: bool = False

class CompanyPatch(BaseModel):
    name: str | None = None
    founder_name: str | None = None
    idea: str | None = None
    city: str | None = None
    state: str | None = None
    team_size: int | None = Field(default=None, ge=1, le=500)
    budget_inr: int | None = Field(default=None, ge=0)


class Note(BaseModel):
    note: str = Field(min_length=1, max_length=1000)


class Text(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class ContentIn(BaseModel):
    content: dict[str, Any]


class Version(BaseModel):
    version: int


class Step(BaseModel):
    step: str = Field(min_length=1, max_length=500)


class Pause(BaseModel):
    paused: bool


class Ask(BaseModel):
    q: str = Field(min_length=2, max_length=500)
    agent: str = "compliance"


class ImageIn(BaseModel):
    kind: Literal["logo", "mockup", "hero", "poster", "social", "slide_bg"] = "logo"


class Answer(BaseModel):
    text: str = Field(max_length=3000)
