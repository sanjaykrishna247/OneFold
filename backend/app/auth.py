"""Sign-in for the prototype: one invited account from .env, a signed session cookie, and a guard on /api.

How it works (for the viva):
- The password is never stored. `.env` keeps `pbkdf2_sha256$<iterations>$<salt>$<hash>`; `verify_password`
  hashes what was typed with the same salt and compares in constant time.
- A session is the cookie `onefold_session` = base64(JSON {email, exp}) + "." + HMAC-SHA256 of it with
  SESSION_SECRET. The browser cannot change it without breaking the signature. HttpOnly: scripts cannot read it.
- `guard` (middleware in main.py) lets /api/auth/* and /api/health through and answers 401 for any other /api
  call without a valid session.
- The live Boardroom stream may go straight to the backend (another domain, so no cookie): it carries a
  12-hour pass for that one company's stream, from GET /api/auth/stream-pass.
- Google sign-in can be added later by issuing the same session after Google confirms the email.
"""
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from collections import defaultdict, deque

from fastapi import Request
from fastapi.responses import JSONResponse

from .config import settings

COOKIE = "onefold_session"
ITERATIONS = 600_000
PUBLIC = ("/api/auth/", "/api/health")
SIGN_IN_FIRST = "Sign in to use OneFold."

_secret = settings.SESSION_SECRET.encode() or secrets.token_bytes(32)  # random: sessions end when the server restarts


def hash_password(password: str, iterations: int = ITERATIONS) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), iterations).hex()
    return f"pbkdf2_sha256${iterations}${salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iterations, salt, digest = stored.strip().split("$")
        if scheme != "pbkdf2_sha256":
            return False
        typed = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(iterations)).hex()
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(typed, digest)


def check_login(email: str, password: str) -> bool:
    """True when both match the invited account. The password is always hashed, so timing says nothing."""
    same_email = hmac.compare_digest(email.strip().lower().encode(), settings.LOGIN_EMAIL.strip().lower().encode())
    good_password = verify_password(password, settings.LOGIN_PASSWORD_HASH)
    return same_email and good_password


def _sign(data: bytes) -> str:
    return base64.urlsafe_b64encode(hmac.new(_secret, data, hashlib.sha256).digest()).decode().rstrip("=")


STREAM_HOURS = 12


def _token(data: dict) -> str:
    body = base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")
    return f"{body}.{_sign(body.encode())}"


def _read(token: str | None) -> dict | None:
    """The token's data if the signature holds, it has not expired, and it is for the invited account."""
    if not token or "." not in token:
        return None
    body, signature = token.rsplit(".", 1)
    if not hmac.compare_digest(signature, _sign(body.encode())):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except ValueError:
        return None
    if not isinstance(data, dict) or data.get("exp", 0) < time.time() or data.get("email") != settings.LOGIN_EMAIL.strip().lower():
        return None
    return data


def make_session(email: str) -> str:
    return _token({"email": email.strip().lower(), "exp": int(time.time()) + settings.SESSION_DAYS * 86400})


def read_session(token: str | None) -> str | None:
    """The signed-in email, or None if the cookie is missing, altered, expired or for another account."""
    data = _read(token)
    return data["email"] if data and "scope" not in data else None  # a stream pass is not a session


def make_stream_pass(email: str, company_id: int) -> str:
    """A pass for one company's Boardroom stream only. The live stream goes straight to the backend (Render), where
    the site's cookie is not sent, so the page asks for this pass first and puts it in the stream URL."""
    return _token({"email": email, "scope": "stream", "cid": company_id, "exp": int(time.time()) + STREAM_HOURS * 3600})


def stream_pass_ok(token: str | None, company_id: int) -> bool:
    data = _read(token)
    return bool(data and data.get("scope") == "stream" and data.get("cid") == company_id)


STREAM_PATH = re.compile(r"^/api/companies/(\d+)/boardroom/stream$")


def signed_in(request: Request) -> str | None:
    if not settings.auth_enabled:
        return "local"
    return read_session(request.cookies.get(COOKIE))


class Attempts:
    """At most 5 wrong passwords per address in 5 minutes, so the password cannot be guessed by brute force."""
    LIMIT, WINDOW = 5, 300

    def __init__(self) -> None:
        self.failed: dict[str, deque[float]] = defaultdict(deque)

    def wait(self, who: str) -> int:
        """Seconds until this address may try again (0 = now)."""
        q, now = self.failed[who], time.time()
        while q and q[0] < now - self.WINDOW:
            q.popleft()
        return int(q[0] + self.WINDOW - now) + 1 if len(q) >= self.LIMIT else 0

    def fail(self, who: str) -> None:
        self.failed[who].append(time.time())

    def clear(self, who: str) -> None:
        self.failed.pop(who, None)


attempts = Attempts()


async def guard(request: Request, call_next):
    """Middleware: every /api call needs a session, except sign-in itself and the health check."""
    path = request.url.path
    if settings.auth_enabled and path.startswith("/api") and not path.startswith(PUBLIC) and not signed_in(request):
        stream = STREAM_PATH.match(path)
        if not (stream and stream_pass_ok(request.query_params.get("pass"), int(stream.group(1)))):
            return JSONResponse(status_code=401, content={"detail": SIGN_IN_FIRST})
    return await call_next(request)
