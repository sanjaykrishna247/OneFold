"""The founder's journey through the API, with the agents on templates."""
from app.orchestrator.runner import runner

from .conftest import run_whole_file

TECH = {"name": "Ledgerly", "founder_name": "Nila", "idea": "Simple billing for small shops", "sector": "tech",
        "city": "Pune", "state": "Maharashtra", "team_size": 3, "budget_inr": 300000}


async def test_whole_file_from_the_founders_details(api):
    company = (await api.post("/api/companies", json=TECH)).json()
    assert company["mode"] == "template" and company["stages"][0]["status"] == "active"
    final = await run_whole_file(api, company["id"])
    assert final["health"]["overall"] == 100
    assert all(s["status"] == "done" for s in final["stages"])
    outputs = (await api.get(f"/api/companies/{company['id']}/outputs")).json()
    text = str(outputs) + str((await api.get(f"/api/companies/{company['id']}/boardroom")).json())
    assert len(outputs) == 11 and "Pune" in text and "Simple billing for small shops" in text
    assert "millet" not in text.lower() and "fssai" not in text.lower()
    assert "₹1,35,000" in text  # 45% of the founder's own budget
    schemes = (await api.get(f"/api/companies/{company['id']}/schemes")).json()
    assert schemes[0]["status"] == "not eligible"


async def test_locked_stage_and_bad_input(api):
    company = (await api.post("/api/companies", json=TECH)).json()
    r = await api.post(f"/api/companies/{company['id']}/stages/launch/run")
    assert r.status_code == 409 and r.json()["detail"] == "Approve the earlier stage first."
    r = await api.post("/api/companies", json={**TECH, "team_size": 0})
    assert r.status_code == 422 and "team size" in r.json()["detail"]


async def test_sample_file_editing_and_versions(api):
    sample = (await api.post("/api/companies/sample")).json()
    assert sample["health"]["overall"] == 25 and sample["stages"][2]["status"] == "active"
    outputs = (await api.get(f"/api/companies/{sample['id']}/outputs")).json()
    reg = next(o for o in outputs if o["kind"] == "registration")
    r = (await api.post(f"/api/outputs/{reg['id']}/reject", json={"note": "We are three founders"})).json()
    assert r["approval"] == "pending" and r["founder_note"] == "We are three founders" and r["version"] == 1
    edited = (await api.patch(f"/api/outputs/{reg['id']}", json={"content": {**reg["content"], "why": "Changed"}})).json()
    assert edited["version"] == 2 and edited["founder_note"] is None
    back = (await api.post(f"/api/outputs/{reg['id']}/restore", json={"version": 1})).json()
    assert back["version"] == 3 and back["content"]["why"] == reg["content"]["why"]
    ticked = (await api.post(f"/api/outputs/{reg['id']}/steps", json={"step": "A"})).json()
    assert ticked["done_steps"] == ["A"]
    approved = (await api.post(f"/api/outputs/{reg['id']}/approve")).json()
    assert approved["approval"] == "approved"
    company = (await api.get(f"/api/companies/{sample['id']}")).json()
    assert company["stages"][3]["status"] == "active" and company["health"]["overall"] == 33


async def test_pause_and_continue(api):
    company = (await api.post("/api/companies", json=TECH)).json()
    runner.delay = 0.2
    try:
        await api.post(f"/api/companies/{company['id']}/stages/idea/run")
        await api.post(f"/api/companies/{company['id']}/pause", json={"paused": True})
        mid = (await api.get(f"/api/companies/{company['id']}")).json()
        assert mid["paused"] and mid["stages"][0]["played"] < 2
        await api.post(f"/api/companies/{company['id']}/pause", json={"paused": False})
        await runner.idle()
    finally:
        runner.delay = 0
    done = (await api.get(f"/api/companies/{company['id']}")).json()
    assert done["stages"][0]["played"] == 2 and done["running"] is None


async def test_ask_personas_logos_and_practice(api):
    sample = (await api.post("/api/companies/sample")).json()
    cid = sample["id"]
    found = (await api.post(f"/api/companies/{cid}/chat", json={"q": "Do I need GST registration?"})).json()
    assert found["found"] and "gst" in found["cites"]
    missing = (await api.post(f"/api/companies/{cid}/chat", json={"q": "How do I patent a machine?"})).json()
    assert not missing["found"] and missing["cites"] == []
    price = (await api.post(f"/api/companies/{cid}/personas/ask", json={"q": "What would you pay?"})).json()
    place = (await api.post(f"/api/companies/{cid}/personas/ask", json={"q": "Where should we deliver?"})).json()
    assert len(price) == 5 and price[0]["answer"] != place[0]["answer"]
    first = (await api.get(f"/api/companies/{cid}/images")).json()
    assert [i["drawn_id"] for i in first] == ["ear", "kolam", "tin"]
    kit = (await api.post(f"/api/companies/{cid}/images", json={"kind": "logo"})).json()
    assert len(kit["logos"]) == 3 and kit["logos"][0]["drawn_id"].startswith("letter:")
    chosen = (await api.post(f"/api/images/{kit['logos'][1]['id']}/choose")).json()
    assert chosen["chosen"]["id"] == kit["logos"][1]["id"]
    s = (await api.post(f"/api/companies/{cid}/pitch/session")).json()
    good = "We asked 40 customers last month and 18 paid for a trial pack, because it tasted like home and cost less than tea."
    for i in range(6):
        s = (await api.post(f"/api/pitch/sessions/{s['id']}/answer", json={"text": good if i == 0 else ""})).json()
    assert s["result"]["overall"] == 17 and s["result"]["scores"][0]["value"] == 10
    assert (await api.get(f"/api/companies/{cid}/pitch/sessions")).json()[-1]["overall"] == 17
    assert (await api.delete(f"/api/companies/{cid}")).status_code == 204
    assert (await api.get(f"/api/companies/{cid}")).status_code == 404


async def test_note_is_saved_without_a_reply_and_reaches_the_prompts(api):
    company = (await api.post("/api/companies", json=TECH)).json()
    r = (await api.post(f"/api/companies/{company['id']}/notes", json={"text": "Start with pharmacies, not every shop"})).json()
    assert r["status"] == "saved"
    minutes = (await api.get(f"/api/companies/{company['id']}/boardroom")).json()
    assert [m["kind"] for m in minutes[-2:]] == ["note", "system"] and minutes[-1]["text"] == "Saved. Your team will use this from now on."


async def test_private_chat_with_a_department(api):
    sample = (await api.post("/api/companies/sample")).json()
    cid = sample["id"]
    legal = (await api.post(f"/api/companies/{cid}/agents/compliance/chat", json={"q": "Do I need GST registration?"})).json()
    assert legal["cites"] and "gst" in legal["cites"]
    strategy = (await api.post(f"/api/companies/{cid}/agents/strategy/chat", json={"q": "Which customers did you pick and why?"})).json()
    assert strategy["answer"] and strategy["source"] == "template"
    pitch = (await api.post(f"/api/companies/{cid}/agents/pitch/chat", json={"q": "Show me the slides"})).json()
    assert "not filed anything" in pitch["answer"]
    assert (await api.post(f"/api/companies/{cid}/agents/nobody/chat", json={"q": "hello"})).status_code == 404
