"""Sign in, sign out, and who is signed in. See app/auth.py for how sessions work."""
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..auth import COOKIE, SIGN_IN_FIRST, STREAM_HOURS, attempts, check_login, make_session, make_stream_pass, signed_in
from ..config import settings

router = APIRouter(prefix="/api/auth", tags=["auth"])

WRONG = "That email and password don't match. Check them and try again."


class Login(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


def _who(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.get("/me")
async def me(request: Request):
    email = signed_in(request)
    return {"auth_required": settings.auth_enabled, "signed_in": bool(email), "email": email if settings.auth_enabled else None}


@router.post("/login")
async def login(body: Login, request: Request, response: Response):
    if not settings.auth_enabled:
        return {"signed_in": True, "email": None}
    who = _who(request)
    if wait := attempts.wait(who):
        minutes = max(1, round(wait / 60))
        raise HTTPException(429, f"Too many wrong attempts. Try again in {minutes} minute{'s' if minutes > 1 else ''}.")
    if not check_login(body.email, body.password):
        attempts.fail(who)
        raise HTTPException(401, WRONG)
    attempts.clear(who)
    response.set_cookie(COOKIE, make_session(body.email), max_age=settings.SESSION_DAYS * 86400, httponly=True,
                        secure=settings.COOKIE_SECURE, samesite="lax", path="/")
    return {"signed_in": True, "email": body.email.strip().lower()}


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"signed_in": False}


@router.get("/stream-pass")
async def stream_pass(company_id: int, request: Request):
    """A pass for the live Boardroom stream when it is served from another domain (see app/auth.py)."""
    email = signed_in(request)
    if not email:
        raise HTTPException(401, SIGN_IN_FIRST)
    if not settings.auth_enabled:
        return {"pass": None, "expires_in": None}
    return {"pass": make_stream_pass(email, company_id), "expires_in": STREAM_HOURS * 3600}
