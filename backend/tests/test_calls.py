"""CEO calls (CALL_FEATURE.md section 8): watchdog rules, the Bolna client, the intent extractor,
Simulate call validation and the in-app call ending in a confirm card."""
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.config import settings
from app.services.call_watchdog import should_call
from app.voice import caller
from app.voice.base import mask, normalise_phone, scrub
from app.voice.bolna_call import BolnaClient
from app.voice.intent import clean, rule_intent


class Doc:
    def __init__(self, id: int, title: str):
        self.id, self.title = id, title


NOON_IST = datetime(2026, 12, 23, 6, 30, tzinfo=timezone.utc)  # 12:00 in Coimbatore
LATE_IST = datetime(2026, 12, 23, 17, 0, tzinfo=timezone.utc)  # 22:30 in Coimbatore


def decide(**over):
    base = dict(oldest_pending_minutes=6, last_call_at=None, at=NOON_IST, quiet_hours="21:30-08:00", paused_until=None, callback_at=None, call_live=False)
    return should_call(**{**base, **over})


@pytest.fixture
def call_rules(monkeypatch):
    monkeypatch.setattr(settings, "CALL_AFTER_MINUTES", 5)
    monkeypatch.setattr(settings, "CALL_COOLDOWN_MINUTES", 30)


def test_watchdog_waits_for_five_minutes(call_rules):
    assert decide(oldest_pending_minutes=4) is None
    assert decide(oldest_pending_minutes=6) == "watchdog"
    assert decide(oldest_pending_minutes=None) is None


def test_watchdog_respects_cooldown_quiet_hours_pause_and_live_calls(call_rules):
    assert decide(last_call_at=NOON_IST - timedelta(minutes=10)) is None
    assert decide(last_call_at=NOON_IST - timedelta(minutes=31)) == "watchdog"
    assert decide(at=LATE_IST) is None
    assert decide(paused_until=NOON_IST + timedelta(hours=1)) is None
    assert decide(call_live=True) is None
    # "Call me in 10 minutes" skips the cooldown but not quiet hours
    due = NOON_IST - timedelta(minutes=1)
    assert decide(last_call_at=NOON_IST - timedelta(minutes=10), callback_at=due) == "callback"
    assert decide(at=LATE_IST, callback_at=due) is None


def test_phone_is_masked():
    assert mask("+919876543210") == "+91 98xxx xx210"
    assert "9876543210" not in mask("+919876543210")


def test_indian_numbers_become_plus_91():
    for typed in ("98765 43210", "09876543210", "919876543210", "+91 98765-43210"):
        assert normalise_phone(typed) == "+919876543210"
    assert "43210" not in scrub("Invalid number +919876543210 for agent") and "+91 98xxx xx210" in scrub("Invalid number +919876543210")


def test_intent_keeps_only_pending_ids():
    pending = [Doc(7, "Company type and registration checklist")]
    assert clean({"intent": "approve", "output_id": "7"}, pending)["intent"] == "approve"
    unknown = clean({"intent": "approve", "output_id": 99}, pending)
    assert unknown["intent"] == "none" and unknown["output_id"] is None


def test_word_rules_read_the_founder():
    pending = [Doc(7, "Company type and registration checklist"), Doc(8, "Privacy policy")]
    said = rule_intent("CEO: Do you want to approve it?\nFounder: Approve the registration checklist", pending)
    assert said["intent"] == "approve" and said["output_id"] == 7
    assert rule_intent("Founder: call me in 20 minutes", pending)["snooze_minutes"] == 20
    assert rule_intent("Founder: please don't approve anything", pending)["intent"] == "none"


def bolna_mock(statuses: list[dict], placed: list | None = None) -> BolnaClient:
    queue = list(statuses)

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            if placed is not None:
                placed.append(request)
            return httpx.Response(200, json={"message": "done", "status": "queued", "execution_id": "ex-1"})
        return httpx.Response(200, json=queue.pop(0) if len(queue) > 1 else queue[0])

    return BolnaClient(http=httpx.AsyncClient(transport=httpx.MockTransport(handler)), poll_every=0, give_up_after=5)


async def test_bolna_does_not_stop_at_call_disconnected():
    client = bolna_mock([{"status": "queued"}, {"status": "in-progress"}, {"status": "call-disconnected"},
                         {"status": "completed", "transcript": "assistant: hi\nuser: approve it", "total_cost": 4.2}])
    seen: list[str] = []

    async def on_status(data):
        seen.append(data["status"])

    final = await client.follow("ex-1", on_status)
    assert final["status"] == "completed" and "call-disconnected" in seen and seen[-1] == "completed"


async def make_company(api) -> int:
    return (await api.post("/api/companies/sample")).json()["id"]


async def test_simulate_explains_what_is_missing(api, monkeypatch):
    cid = await make_company(api)
    r = await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "bolna"})
    assert r.status_code == 422 and r.json()["detail"] == "Add your phone number in Call settings first."
    assert (await api.put(f"/api/companies/{cid}/call-settings", json={"phone_e164": "98765"})).status_code == 422
    await api.put(f"/api/companies/{cid}/call-settings", json={"phone_e164": "+919876543210"})
    r = await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "bolna"})
    assert "Call me when approvals wait" in r.json()["detail"]
    monkeypatch.setattr(settings, "BOLNA_AGENT_ID", "")
    monkeypatch.setattr(settings, "BOLNA_API_KEY", "bn-test")
    body = (await api.put(f"/api/companies/{cid}/call-settings", json={"opted_in": True, "provider": "bolna"})).json()
    assert body["phone_masked"] == "+91 98xxx xx210" and "BOLNA_AGENT_ID" in body["bolna_problem"]


async def test_unclear_approval_shows_the_confirm_card(api):
    cid = await make_company(api)
    call = (await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})).json()
    assert call["status"] == "ringing" and call["script"].endswith("later?")
    assert (await api.post(f"/api/companies/{cid}/calls/simulate", json={"provider": "browser"})).status_code == 409
    await api.post(f"/api/calls/{call['id']}/answer")
    said = (await api.post(f"/api/calls/{call['id']}/browser-reply", json={"text": "Approve it"})).json()
    assert said["reply"].startswith("You want to approve the Company type and registration checklist") and said["reply"].endswith("correct?")
    ended = (await api.post(f"/api/calls/{call['id']}/end")).json()  # hung up without saying yes
    assert ended["status"] == "completed" and ended["intent_status"] == "pending_confirm"
    pending = [o for o in (await api.get(f"/api/companies/{cid}/outputs")).json() if o["approval"] == "pending"]
    assert pending and pending[0]["id"] == ended["intent"]["output_id"]  # not approved without a clear yes
    done = (await api.post(f"/api/calls/{call['id']}/intent/confirm")).json()
    assert done["output"]["approval"] == "approved" and done["call"]["intent_status"] == "confirmed"


async def test_unanswered_bolna_call_falls_back_to_the_app(api, monkeypatch):
    cid = await make_company(api)
    monkeypatch.setattr(settings, "BOLNA_API_KEY", "bn-test")
    monkeypatch.setattr(settings, "BOLNA_AGENT_ID", "agent-1")
    placed: list = []
    monkeypatch.setattr(caller, "bolna", bolna_mock([{"status": "ringing"}, {"status": "no-answer"}], placed))
    await api.put(f"/api/companies/{cid}/call-settings", json={"phone_e164": "+919876543210", "opted_in": True, "provider": "bolna"})
    call = (await api.post(f"/api/companies/{cid}/calls/simulate", json={})).json()
    assert call["provider"] == "bolna" and call["phone_masked"] == "+91 98xxx xx210"
    import json
    sent = placed[0]
    body = json.loads(sent.content)
    assert sent.headers["Authorization"] == "Bearer bn-test" and body["agent_id"] == "agent-1"
    assert body["recipient_phone_number"] == "+919876543210"
    assert set(body["user_data"]) == {"founder_name", "company_name", "stage", "health_score", "pending_items", "next_steps", "how_to", "document_points"}
    assert body["user_data"]["document_points"].startswith("1. This is your Company type and registration checklist")
    assert body["user_data"]["how_to"].endswith("For a clearer view, open it in the app.")
    assert body["user_data"]["stage"] == "Register" and body["user_data"]["health_score"] == "25"
    assert body["user_data"]["pending_items"].startswith("Company type and registration checklist, ")  # "just filed" or "waiting N minutes"
    await caller.settle()
    calls = (await api.get(f"/api/companies/{cid}/calls")).json()
    assert calls[1]["status"] == "no-answer" and calls[0]["provider"] == "browser" and calls[0]["trigger"] == "fallback"


async def test_low_bolna_balance_is_said_plainly(api, monkeypatch):
    cid = await make_company(api)
    monkeypatch.setattr(settings, "BOLNA_API_KEY", "bn-test")
    monkeypatch.setattr(settings, "BOLNA_AGENT_ID", "agent-1")
    monkeypatch.setattr(caller, "bolna", bolna_mock([{"status": "balance-low"}]))
    await api.put(f"/api/companies/{cid}/call-settings", json={"phone_e164": "+919876543210", "opted_in": True, "provider": "bolna"})
    await api.post(f"/api/companies/{cid}/calls/simulate", json={})
    await caller.settle()
    calls = (await api.get(f"/api/companies/{cid}/calls")).json()
    assert calls[1]["error"] == "Bolna credits are low"
    # end the fallback call so it does not ring on
    await api.post(f"/api/calls/{calls[0]['id']}/end")
