"""Generated pictures are kept in the database, so a host that wipes its disk (Render) does not lose them."""
from app.config import settings
from app.llm import nim_client

JPEG = b"\xff\xd8\xff\xe0fake-jpeg-bytes\xff\xd9"


async def test_a_generated_logo_is_stored_in_the_database_and_served_back(api, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")

    async def draw(prompt, seed):
        return JPEG
    monkeypatch.setattr(nim_client.client, "image", draw)
    cid = (await api.post("/api/companies/sample")).json()["id"]
    kit = (await api.post(f"/api/companies/{cid}/images", json={"kind": "logo"})).json()
    urls = [logo["url"] for logo in kit["logos"]]
    assert len(urls) == 3 and all(urls)
    r = await api.get(urls[0])
    assert r.status_code == 200 and r.content == JPEG and r.headers["content-type"] == "image/jpeg"


async def test_a_picture_from_another_computer_says_so(api):
    from app.db import Session
    from app.models import Image
    cid = (await api.post("/api/companies/sample")).json()["id"]
    async with Session() as s:
        image = Image(company_id=cid, kind="logo", style="flux", prompt="p", seed=1, path="/nowhere/1.jpg")
        s.add(image)
        await s.commit()
    r = await api.get(f"/api/images/{image.id}/file")
    assert r.status_code == 404 and "another computer" in r.json()["detail"]
