"""Sign-in: the invited account from .env, the session cookie, and the /api guard (app/auth.py)."""
import httpx
import pytest

from app import auth
from app.auth import hash_password, make_session, read_session, verify_password
from app.config import settings
from app.main import app

EMAIL, PASSWORD = "founder@example.com", "Test_pass_123"


@pytest.fixture
async def locked(api, monkeypatch):
    """Sign-in turned on, and a fresh browser (no cookies) for each test."""
    monkeypatch.setattr(settings, "LOGIN_EMAIL", EMAIL)
    monkeypatch.setattr(settings, "LOGIN_PASSWORD_HASH", hash_password(PASSWORD, iterations=1000))
    auth.attempts.failed.clear()  # the login route holds this same object
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as browser:
        yield browser


def test_the_password_is_stored_only_as_a_salted_hash():
    a, b = hash_password(PASSWORD, 1000), hash_password(PASSWORD, 1000)
    assert PASSWORD not in a and a != b  # a new salt each time
    assert verify_password(PASSWORD, a) and not verify_password("Test_pass_124", a) and not verify_password(PASSWORD, "junk")


async def test_without_a_login_email_the_app_stays_open(api):
    assert (await api.get("/api/auth/me")).json() == {"auth_required": False, "signed_in": True, "email": None}
    assert (await api.get("/api/sources")).status_code == 200


async def test_api_calls_need_a_session_but_health_does_not(locked):
    r = await locked.get("/api/sources")
    assert r.status_code == 401 and r.json()["detail"] == "Sign in to use OneFold."
    assert (await locked.post("/api/companies/sample")).status_code == 401
    assert (await locked.get("/api/health")).status_code == 200
    assert (await locked.get("/api/auth/me")).json() == {"auth_required": True, "signed_in": False, "email": None}


async def test_signing_in_sets_an_httponly_cookie_and_opens_the_api(locked):
    r = await locked.post("/api/auth/login", json={"email": " Founder@Example.com ", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["email"] == EMAIL
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and PASSWORD.lower() not in cookie
    assert (await locked.get("/api/sources")).status_code == 200
    assert (await locked.get("/api/auth/me")).json()["signed_in"] is True
    await locked.post("/api/auth/logout")
    locked.cookies.clear()
    assert (await locked.get("/api/sources")).status_code == 401


async def test_a_wrong_password_is_refused_with_a_clear_message(locked):
    r = await locked.post("/api/auth/login", json={"email": EMAIL, "password": "nope-nope"})
    assert r.status_code == 401 and r.json()["detail"] == "That email and password don't match. Check them and try again."
    assert "set-cookie" not in r.headers


async def test_five_wrong_passwords_lock_the_address_for_a_while(locked):
    for _ in range(5):
        await locked.post("/api/auth/login", json={"email": EMAIL, "password": "guess-guess"})
    r = await locked.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert r.status_code == 429 and "Too many wrong attempts" in r.json()["detail"]


async def test_an_altered_or_expired_cookie_is_refused(locked, monkeypatch):
    token = make_session(EMAIL)
    assert read_session(token) == EMAIL
    body, sig = token.rsplit(".", 1)
    assert read_session(body[:-2] + "xx." + sig) is None  # changed payload
    assert read_session(token + "x") is None  # changed signature
    locked.cookies.set(auth.COOKIE, body + ".forged")
    assert (await locked.get("/api/sources")).status_code == 401
    monkeypatch.setattr(settings, "SESSION_DAYS", -1)
    assert read_session(make_session(EMAIL)) is None


async def test_the_live_stream_accepts_its_own_pass_and_nothing_else(locked):
    await locked.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
    made = await locked.post("/api/companies/sample")
    assert made.status_code == 200, made.text
    cid = made.json()["id"]
    issued = (await locked.get(f"/api/auth/stream-pass?company_id={cid}")).json()["pass"]
    locked.cookies.clear()
    assert (await locked.get(f"/api/auth/stream-pass?company_id={cid}")).status_code == 401  # needs the session
    assert auth.stream_pass_ok(issued, cid) and not auth.stream_pass_ok(issued, cid + 1)
    assert read_session(issued) is None  # a stream pass is not a session
    assert (await locked.get(f"/api/companies/{cid}?pass={issued}")).status_code == 401  # only the stream
    assert (await locked.get(f"/api/companies/{cid + 1}/boardroom/stream?pass={issued}")).status_code == 401
