import os
import tempfile

# Settings are read at import, so the test database and template speed are set first.
_db = tempfile.mkdtemp()
# TEST_DATABASE_URL runs the same tests on Postgres, e.g. before deploying to Supabase.
os.environ.update(DATABASE_URL=os.environ.get("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{_db}/test.db", NVIDIA_API_KEY="", TEMPLATE_DELAY_S="0", DEMO_MODE="false",
                  # Never place a real call or send a real email from a test, whatever .env holds.
                  BOLNA_API_KEY="", BOLNA_AGENT_ID="", RESEND_API_KEY="", VOICE_PROVIDER="browser",
                  # ...and never spend Firecrawl credits: tools tests replace the Firecrawl calls with fakes.
                  FIRECRAWL_API_KEY="",
                  # Sign-in off unless a test turns it on (tests/test_auth.py).
                  LOGIN_EMAIL="", LOGIN_PASSWORD_HASH="")

import httpx  # noqa: E402
import pytest  # noqa: E402

from app.main import app, prepare  # noqa: E402
from app.orchestrator.runner import runner  # noqa: E402


@pytest.fixture(autouse=True)
def chat_tools_follows_chat(monkeypatch):
    """Tests fake NVIDIA by replacing client.chat. Tool rounds use client.chat_tools, so by default it is answered
    by whatever client.chat is now: a Legal or Scheme matcher reply first calls search_knowledge (as the prompt
    says), then the fake sees the passages it returned as SOURCES. Tool tests replace chat_tools themselves."""
    import json

    from app.llm import nim_client

    async def chat_tools(messages, tools, model=None, max_tokens=1500, temperature=0.2):
        system = messages[0]["content"]
        names = {t["function"]["name"] for t in tools or []}
        results = [m["content"] for m in messages if m.get("role") == "tool"]
        if "search_knowledge" in names and not results and "at a boardroom meeting" in system \
                and any(a in system for a in ("Legal", "Compliance", "Scheme matcher")):
            asked = messages[1]["content"].split("\n")[0].replace("Founder's message: ", "")
            return {"content": "", "tool_calls": [{"id": "t1", "name": "search_knowledge", "arguments": json.dumps({"query": asked})}]}
        if results:
            system = system.replace("SOURCES: (none given up front: use your tools)", "SOURCES: " + "\n".join(results))
        user = next((m["content"] for m in messages if m.get("role") == "user"), "")
        content = await nim_client.client.chat([{"role": "system", "content": system}, {"role": "user", "content": user}],
                                               model=model, max_tokens=max_tokens)
        return {"content": content, "tool_calls": []}

    monkeypatch.setattr(nim_client.client, "chat_tools", chat_tools)
    from app.agents import base
    base._resting_until.clear()  # a model one test made "rest" must not be skipped in the next test


@pytest.fixture(scope="session")
async def api():
    await prepare()
    runner.start()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        yield client
    await runner.stop()


async def approve_all(api, company_id: int, stage: str) -> None:
    for o in (await api.get(f"/api/companies/{company_id}/outputs", params={"stage": stage})).json():
        assert (await api.post(f"/api/outputs/{o['id']}/approve")).status_code == 200


async def run_whole_file(api, company_id: int) -> dict:
    for stage in ["idea", "validate", "register", "comply", "launch", "grow"]:
        r = await api.post(f"/api/companies/{company_id}/stages/{stage}/run")
        assert r.status_code == 200, r.text
        await runner.idle()
        await approve_all(api, company_id, stage)
    return (await api.get(f"/api/companies/{company_id}")).json()

