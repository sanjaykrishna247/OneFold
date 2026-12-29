"""Real phone calls through Bolna (CALL_FEATURE.md section 3).

POST {BOLNA_BASE_URL}/call places the call; GET /executions/{id} is polled every 5 s until a final status
(never stopping at call-disconnected, whose data is incomplete), giving up after 5 minutes. Polling, not
webhooks, because the app runs on localhost. The API key is only ever sent in the Authorization header."""
import asyncio
import logging
from typing import Any

import httpx

from ..config import settings
from .base import BOLNA_FINAL, scrub

log = logging.getLogger(__name__)


class BolnaError(Exception):
    """A failure written so the founder can act on it."""


def _friendly(resp: httpx.Response) -> BolnaError:
    try:
        body = resp.json()
        detail = body.get("message") or body.get("detail") or body.get("error") if isinstance(body, dict) else None
    except ValueError:
        detail = None
    text = str(detail or "").lower()
    if resp.status_code in (401, 403):
        return BolnaError("Bolna did not accept the API key. Check BOLNA_API_KEY in .env.")
    if resp.status_code == 402 or "balance" in text or "credit" in text:
        return BolnaError("Bolna credits are low. Top up at platform.bolna.ai, or use the in-app call.")
    if resp.status_code == 404 and "agent" in text:
        return BolnaError("Bolna does not know this agent. Check BOLNA_AGENT_ID in .env.")
    if resp.status_code == 429:
        return BolnaError("Bolna is busy. Try again in a minute.")
    return BolnaError(scrub(f"Bolna could not place the call{': ' + str(detail) if detail else ''} (error {resp.status_code})."))


class BolnaClient:
    def __init__(self, http: httpx.AsyncClient | None = None, poll_every: float = 5.0, give_up_after: float = 300.0):
        self.http = http or httpx.AsyncClient(timeout=30)
        self.poll_every = poll_every
        self.give_up_after = give_up_after

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {settings.BOLNA_API_KEY.strip()}", "Content-Type": "application/json"}

    async def place(self, phone: str, user_data: dict[str, str]) -> dict[str, Any]:
        """Returns Bolna's reply: {"message", "status": "queued", "execution_id"}."""
        body = {"agent_id": settings.BOLNA_AGENT_ID.strip(), "recipient_phone_number": phone, "user_data": user_data}
        try:
            resp = await self.http.post(f"{settings.BOLNA_BASE_URL}/call", json=body, headers=self.headers)
        except httpx.TransportError as exc:
            raise BolnaError("Could not reach Bolna. Check your internet connection.") from exc
        if resp.status_code >= 400:
            raise _friendly(resp)
        data = resp.json()
        if not data.get("execution_id"):
            raise BolnaError("Bolna did not return a call id. Check the agent in Bolna's dashboard.")
        return data

    async def execution(self, execution_id: str) -> dict[str, Any]:
        resp = await self.http.get(f"{settings.BOLNA_BASE_URL}/executions/{execution_id}", headers=self.headers)
        if resp.status_code >= 400:
            raise _friendly(resp)
        return resp.json()

    async def stop(self, execution_id: str) -> bool:
        """Cancels a queued or scheduled call (POST /call/{id}/stop). Bolna cannot stop a call already in progress,
        so a refusal is normal and simply returns False."""
        try:
            resp = await self.http.post(f"{settings.BOLNA_BASE_URL}/call/{execution_id}/stop", headers=self.headers)
        except httpx.TransportError:
            return False
        return resp.status_code < 300

    async def follow(self, execution_id: str, on_status=None) -> dict[str, Any]:
        """Polls until a final status. `on_status(data)` is awaited whenever the status changes.
        Returns the final execution, or {"status": "timeout"} after give_up_after seconds."""
        waited, last = 0.0, None
        while waited <= self.give_up_after:
            try:
                data = await self.execution(execution_id)
            except (BolnaError, httpx.TransportError) as exc:
                log.info("Bolna poll failed, trying again: %s", exc)
                data = {"status": last}
            status = data.get("status")
            if status != last and status and on_status:
                await on_status(data)
            last = status or last
            if status in BOLNA_FINAL:
                return data
            await asyncio.sleep(self.poll_every)
            waited += self.poll_every or 1
        return {"status": "timeout"}


def transcript_text(data: dict[str, Any]) -> str:
    """Bolna's transcript is usually a string of "assistant: ... / user: ..." lines; lists are joined the same way."""
    raw = data.get("transcript") or ""
    if isinstance(raw, list):
        return "\n".join(f"{t.get('role', 'speaker')}: {t.get('content', '')}" if isinstance(t, dict) else str(t) for t in raw)
    return str(raw)


def recording(data: dict[str, Any]) -> str | None:
    tel = data.get("telephony_data") or {}
    return tel.get("recording_url") if isinstance(tel, dict) else None


bolna = BolnaClient()
