"""Agents with the AI switched on, using a fake NVIDIA that returns canned JSON for each prompt."""
import json

import pytest

from app.config import settings
from app.llm import nim_client
from app.orchestrator.runner import runner

from .conftest import run_whole_file
from .test_flow import TECH

CANNED = {
    "You are the CEO agent": {"business_summary": "Billing for shops", "welcome_note": "Welcome, Nila. The Planner goes first.",
                              "stages": [{"key": "idea", "goal": "Prove shops want simpler billing.", "focus": ["Kirana stores"]}], "risks_to_watch": ["Price"]},
    "You are the Planner agent": {"why": "W", "how": ["Talk to ten shops"], "boardroom_message": "Canvas ready.",
                                   "output": {"lean_canvas": {"problem": ["Slow bills"], "unique_value": "Bills in a tap"},
                                              "icp": {"name": "Kirana owner", "pain_points": ["Queues"]},
                                              "competitors": [{"type": "Paper books", "strength": "Free", "gap_we_fill": "Speed"}],
                                              "revenue_model": "Monthly plan", "validation_questions": ["How do you bill today?"]}},
    "You are the Legal & Compliance agent": {"why": "W", "how": ["Read it"], "boardroom_message": "Checklist ready.",
                                             "output": {"recommended_company_type": {"type": "Private limited company", "reasons": ["Shares"], "cites": ["mca#0", "made#9"]},
                                                        "checklist": [{"order": 1, "step": "Register the company", "where": "MCA", "cites": ["mca#1"]}],
                                                        "annual_calendar": [{"item": "Annual filings", "frequency": "Yearly", "cites": ["annual#0"]}],
                                                        "privacy_policy_draft": "## What we collect\nYour name.\n- Email", "gaps": ["Shop licence rules"]}},
    "You are the Marketing agent": {"why": "W", "how": ["Post daily"], "boardroom_message": "Brand ready.",
                                    "output": {"brand_brief": {"positioning_statement": "Billing that keeps up"},
                                               "landing_page": {"headline": "Bill in a tap", "primary_cta": "Start free"},
                                               "channels": [{"channel": "WhatsApp", "why": "Shops use it", "budget_share_percent": 40}],
                                               "content_plan_30_days": [{"day": d, "platform": "Instagram", "idea": "Tip", "format": "post"} for d in range(1, 31)]}},
    "You are the Pitch agent": {"why": "W", "how": ["Practise"], "boardroom_message": "Kit ready.",
                                "output": {"slides": [{"n": i, "title": f"S{i}", "headline": f"H{i}"} for i in range(1, 11)], "elevator_pitch": "We bill.",
                                           "brand_palette": [{"name": "Pine", "hex": "#1F4D45"}], "image_prompts": [{"kind": "logo", "prompt": "A flat tick mark"}]}},
    "You match a startup to government schemes": {"matches": [{"scheme": "Startup India Seed Fund", "status": "check eligibility", "why": "Early stage",
                                                               "cites": ["seedfund#0", "gst#0"]}], "boardroom_message": "One scheme fits."},
    "You are a panel of three simulated investors": {"scores": {"problem": 7, "team": 5}, "overall": 61, "verdict": "Promising. Show numbers.",
                                                     "top_strengths": ["Clear"], "top_fixes": ["Traction"]},
    "Create 5 distinct customer personas": {"personas": [{"name": f"P{i}", "age": 30 + i, "one_line_bio": "Shop owner"} for i in range(5)]},
}
REACTION = {"kind": "flag", "text": "Watch the data rules."}


@pytest.fixture
def fake_nvidia(monkeypatch):
    calls = []
    bad_once = {"done": False}

    async def chat(messages, model=None, max_tokens=1500, temperature=0.3):
        system = messages[0]["content"]
        if "Write ONE short reaction" in system:
            return json.dumps(REACTION)
        calls.append(system[:60])
        for start, reply in CANNED.items():
            if system.startswith(start):
                if start.startswith("You are the Planner") and not bad_once["done"]:
                    bad_once["done"] = True
                    return "Sure! Here is the canvas: {not json"
                return json.dumps(reply)
        raise AssertionError(f"Unexpected prompt: {system[:80]}")

    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setattr(nim_client.client, "chat", chat)
    return calls


async def test_agents_write_every_document(api, fake_nvidia):
    company = (await api.post("/api/companies", json=TECH)).json()
    await runner.idle()
    planned = (await api.get(f"/api/companies/{company['id']}")).json()
    assert planned["mode"] == "ai" and planned["welcome_note"].startswith("Welcome, Nila")
    assert planned["stages"][0]["goal"] == "Prove shops want simpler billing"
    final = await run_whole_file(api, company["id"])
    assert final["health"]["overall"] == 100
    outputs = {o["kind"]: o for o in (await api.get(f"/api/companies/{company['id']}/outputs")).json()}
    assert len(outputs) == 11 and all(o["source"] == "ai" for o in outputs.values())
    reg = outputs["registration"]["content"]["blocks"]
    assert reg[1]["cites"] == ["mca"]  # "made#9" was never retrieved, so it is dropped
    assert len(outputs["launch-plan"]["content"]["blocks"][3]["rows"]) == 30
    assert outputs["pitch-kit"]["content"]["data"]["slides"][0]["headline"] == "H1"
    schemes = (await api.get(f"/api/companies/{company['id']}/schemes")).json()
    assert schemes[0]["cites"] == ["seedfund"]  # scheme search only reads knowledge/schemes
    minutes = (await api.get(f"/api/companies/{company['id']}/boardroom")).json()
    assert any(m["text"] == "Watch the data rules." and m["kind"] == "flag" for m in minutes)
    assert len((await api.get(f"/api/companies/{company['id']}/personas")).json()) == 5
    # The first Strategy reply was broken; the agent retried with the error and carried on.
    assert sum(c.startswith("You are the Planner") for c in fake_nvidia) == 3


async def test_reject_makes_the_agent_revise(api, fake_nvidia):
    company = (await api.post("/api/companies", json=TECH)).json()
    await runner.idle()
    await api.post(f"/api/companies/{company['id']}/stages/idea/run")
    await runner.idle()
    [canvas] = (await api.get(f"/api/companies/{company['id']}/outputs")).json()
    await api.post(f"/api/outputs/{canvas['id']}/reject", json={"note": "Focus on pharmacies"})
    await runner.idle()
    [revised] = (await api.get(f"/api/companies/{company['id']}/outputs")).json()
    assert revised["version"] == 2 and revised["approval"] == "pending" and revised["history"][0]["version"] == 1


async def test_failure_is_shown_and_the_stage_can_continue(api, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")

    async def busy(*_args, **_kwargs):
        raise nim_client.LLMError("NVIDIA's free tier is busy. Wait a minute, then press Continue.")

    monkeypatch.setattr(nim_client.client, "chat", busy)
    company = (await api.post("/api/companies", json=TECH)).json()
    await api.post(f"/api/companies/{company['id']}/stages/idea/run")
    await runner.idle()
    state = (await api.get(f"/api/companies/{company['id']}")).json()
    minutes = (await api.get(f"/api/companies/{company['id']}/boardroom")).json()
    assert state["running"] is None and state["stages"][0]["played"] == 0
    assert "free tier is busy" in minutes[-1]["text"] and minutes[-1]["kind"] == "flag"
