"""Call content, email, contact details, approve by voice and no calls for approved documents."""
import json

import httpx
import pytest
from sqlalchemy import func, select

from app.config import settings
from app.db import Session
from app.models import CallLog, CallSettings, EmailLog, Output
from app.orchestrator.runner import runner
from app.services import email as email_service
from app.services.call_watchdog import check_once
from app.voice.base import MOBILE_ERROR, indian_mobile
from app.voice.briefing import CLOSING_APP, CLOSING_EMAIL, bolna_variables, briefing, build_facts
from app.voice.intent import voice_approval
from app.voice.points import document_points

FOUNDER = {"name": "Kaveri Foods", "founder_name": "Meena", "idea": "Ready-to-cook millet dosa mix for busy families", "sector": "food",
           "city": "Coimbatore", "state": "Tamil Nadu", "team_size": 2, "budget_inr": 150000}


class Doc:
    def __init__(self, id: int, title: str):
        self.id, self.title = id, title


@pytest.fixture
def resend(monkeypatch):
    """A fake Resend that records every email. Set .reply to change its answer."""
    class Fake:
        sent: list = []
        reply = (200, {"id": "email-1"})

    fake = Fake()
    fake.sent = []

    def handler(request: httpx.Request) -> httpx.Response:
        fake.sent.append(json.loads(request.content))
        return httpx.Response(fake.reply[0], json=fake.reply[1])

    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test")
    monkeypatch.setattr(email_service, "_http", httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    return fake


@pytest.fixture
def due_now(monkeypatch):
    monkeypatch.setattr(settings, "CALL_AFTER_MINUTES", 0)
    monkeypatch.setattr(settings, "CALL_COOLDOWN_MINUTES", 0)
    monkeypatch.setattr(settings, "CALL_QUIET_HOURS", "")


async def new_file(api, **contact) -> int:
    r = await api.post("/api/companies", json={**FOUNDER, **contact})
    assert r.status_code == 200, r.text
    return r.json()["id"]


async def file_with_waiting_document(api, **contact) -> int:
    cid = await new_file(api, **contact)
    assert (await api.post(f"/api/companies/{cid}/stages/idea/run")).status_code == 200
    await runner.idle()
    return cid


async def pending_of(api, cid: int) -> list[dict]:
    return [o for o in (await api.get(f"/api/companies/{cid}/outputs")).json() if o["approval"] == "pending"]


async def calls_of(cid: int) -> list[CallLog]:
    async with Session() as s:
        return list(await s.scalars(select(CallLog).where(CallLog.company_id == cid).order_by(CallLog.id)))


# Contact details -------------------------------------------------------------------------------------------

def test_mobile_numbers_in_every_format():
    for typed in ("98765 43210", "09876543210", "919876543210", "+91 98765-43210", "  9876543210 "):
        assert indian_mobile(typed) == "+919876543210"
    assert indian_mobile("") == "" and indian_mobile("+91 ") == ""
    for bad in ("12345", "5876543210", "+1 202 555 0100", "98765432101", "abcdefghij"):
        with pytest.raises(ValueError, match="10-digit Indian mobile"):
            indian_mobile(bad)


async def test_onboarding_checks_email_and_mobile(api):
    r = await api.post("/api/companies", json={**FOUNDER, "email": "meena@"})
    assert r.status_code == 422 and r.json()["detail"] == "Enter a valid email, like name@example.com"
    r = await api.post("/api/companies", json={**FOUNDER, "phone": "12345"})
    assert r.status_code == 422 and r.json()["detail"] == MOBILE_ERROR
    r = await api.post("/api/companies", json={**FOUNDER, "call_opt_in": True})
    assert r.status_code == 422 and "mobile number" in r.json()["detail"]
    cid = await new_file(api, email="  Meena.K@Example.COM ", phone="098765 43210", call_opt_in=True, email_opt_in=True)
    prefs = (await api.get(f"/api/companies/{cid}/call-settings")).json()
    assert prefs["phone_masked"] == "+91 98xxx xx210" and prefs["opted_in"] and prefs["email_opt_in"]
    async with Session() as s:
        row = await s.get(CallSettings, cid)
        company = await s.get(__import__("app.models", fromlist=["Company"]).Company, cid)
        assert row.phone_e164 == "+919876543210" and company.email == "meena.k@example.com"


async def test_no_contact_details_means_no_calls_and_no_emails(api, resend, due_now):
    cid = await file_with_waiting_document(api)  # opened without email or mobile, like files from before
    assert await pending_of(api, cid)
    await check_once()
    assert await calls_of(cid) == [] and resend.sent == []


# Call content ----------------------------------------------------------------------------------------------

async def test_briefing_is_five_to_eight_points_from_the_document(api):
    cid = await file_with_waiting_document(api)
    async with Session() as s:
        doc = await s.get(Output, (await pending_of(api, cid))[0]["id"])
        points = document_points(doc)
        assert 5 <= len(points) <= 8 and all(len(p.split()) <= 12 for p in points)
        assert points[0].startswith(f"This is your {doc.title}")
        assert any(word in " ".join(points) for word in doc.content["how"][0].split()[:3])  # its own steps
        company = await s.get(__import__("app.models", fromlist=["Company"]).Company, cid)
        facts = await build_facts(s, company, emailed=False)
        script = briefing(facts).script
        assert CLOSING_APP in script and script.endswith("later?") and "One:" in script and "Five:" in script
        assert CLOSING_EMAIL in briefing({**facts, "emailed": True}).script
        assert bolna_variables(facts)["document_points"].count("\n") == len(points) - 1


# Email -----------------------------------------------------------------------------------------------------

async def test_each_document_is_emailed_once(api, resend, due_now):
    cid = await file_with_waiting_document(api, email="meena@example.com", phone="9876543210", call_opt_in=True, email_opt_in=True)
    pending = await pending_of(api, cid)
    await check_once()  # the watchdog pass emails the filed document, then calls about it
    await check_once()
    mine = [m for m in resend.sent if m["to"] == ["meena@example.com"]]
    assert len(mine) == len(pending)
    assert mine[0]["subject"].startswith("For your approval:") and "Open it in OneFold" in mine[0]["html"]
    assert f"/documents/{pending[0]['id']}" in mine[0]["html"]
    calls = await calls_of(cid)
    assert calls and CLOSING_EMAIL in calls[0].script  # the call knows the email went out
    await api.post(f"/api/calls/{calls[0].id}/end")
    await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})  # another call: no second email
    assert len([m for m in resend.sent if m["to"] == ["meena@example.com"]]) == len(pending)


async def test_resend_testing_only_goes_to_the_outbox(api, resend):
    resend.reply = (403, {"message": "You can only send testing emails to your own email address (you@example.com)."})
    cid = await file_with_waiting_document(api, email="other@example.com", email_opt_in=True)
    async with Session() as s:
        await email_service.email_waiting_documents(s)
    emails = (await api.get(f"/api/companies/{cid}/emails")).json()
    assert emails and emails[0]["status"] == "outbox"
    assert emails[0]["error"] == "Email can only go to your Resend account email until a domain is verified."
    async with Session() as s:  # kept in the outbox, not tried again
        await email_service.email_waiting_documents(s)
        assert await s.scalar(select(func.count(EmailLog.id)).where(EmailLog.company_id == cid)) == len(emails)


# Approve by voice ------------------------------------------------------------------------------------------

async def test_read_back_and_yes_approves_by_voice(api):
    cid = await file_with_waiting_document(api)
    doc = (await pending_of(api, cid))[0]
    call = (await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})).json()
    await api.post(f"/api/calls/{call['id']}/answer")
    readback = (await api.post(f"/api/calls/{call['id']}/browser-reply", json={"text": "Approve it"})).json()["reply"]
    assert readback == f"You want to approve the {doc['title']}, correct?"
    yes = (await api.post(f"/api/calls/{call['id']}/browser-reply", json={"text": "Yes"})).json()["reply"]
    assert yes.startswith("Done.")
    ended = (await api.post(f"/api/calls/{call['id']}/end")).json()
    assert ended["intent_status"] == "voice_approved"
    assert not any(o["id"] == doc["id"] for o in await pending_of(api, cid))  # approved, no tap
    company = (await api.get(f"/api/companies/{cid}")).json()
    assert company["health"]["overall"] > 0
    minutes = (await api.get(f"/api/companies/{cid}/boardroom")).json()
    assert any("Approved by voice on the call" in m["text"] and "Approve it … Yes" in m["text"] for m in minutes)
    undone = (await api.post(f"/api/calls/{call['id']}/undo")).json()
    assert undone["intent_status"] == "undone" and any(o["id"] == doc["id"] for o in await pending_of(api, cid))


def test_phone_transcript_needs_a_clear_yes():
    pending = [Doc(7, "Company type and registration checklist"), Doc(8, "Privacy policy")]
    said = "assistant: Here it is.\nuser: approve the checklist\nassistant: You want to approve the Company type and registration checklist, correct?\n"
    assert voice_approval(said + "user: Yes, go ahead", pending)["output_id"] == 7
    assert voice_approval(said + "user: hmm, maybe later", pending) is None
    assert voice_approval(said + "user: no, wait", pending) is None
    assert voice_approval("Approve it\nYes", pending) is None  # no speaker names: never approves


# No call about approved documents --------------------------------------------------------------------------

async def test_approved_document_gets_no_call(api, due_now):
    cid = await file_with_waiting_document(api, phone="9876543210", call_opt_in=True)
    for o in await pending_of(api, cid):
        await api.post(f"/api/outputs/{o['id']}/approve")
    await check_once()
    assert await calls_of(cid) == []
    r = await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})
    assert r.status_code == 409 and "Nothing is waiting" in r.json()["detail"]


async def test_approving_cancels_a_ringing_call_and_the_call_back(api):
    cid = await file_with_waiting_document(api, phone="9876543210", call_opt_in=True)
    doc = (await pending_of(api, cid))[0]
    # a call back the founder asked for
    call = (await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})).json()
    await api.post(f"/api/calls/{call['id']}/answer")
    later = (await api.post(f"/api/calls/{call['id']}/browser-reply", json={"text": "Call me in 10 minutes"})).json()
    assert later["end"] and later["call"]["intent_status"] == "pending_confirm"
    await api.post(f"/api/calls/{call['id']}/intent/confirm")
    assert (await api.get(f"/api/companies/{cid}/call-settings")).json()["callback_at"]
    # a new call starts ringing, then the founder approves the document in the app
    ringing = (await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})).json()
    await api.post(f"/api/outputs/{doc['id']}/approve")
    assert (await api.get(f"/api/calls/{ringing['id']}")).json()["status"] == "canceled"
    assert (await api.get(f"/api/companies/{cid}/call-settings")).json()["callback_at"] is None
    minutes = (await api.get(f"/api/companies/{cid}/boardroom")).json()
    assert any(m["text"].startswith("Call cancelled") for m in minutes)
