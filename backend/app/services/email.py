"""Documents for approval, emailed to the founder through Resend.

One email per document, sent when it is filed (the watchdog's pass finds it) or when a call about it starts,
whichever comes first. Only for founders who gave an email and ticked "Email me documents for approval".
If Resend will only send to the account's own address (no verified domain yet), the email is kept in the
in-app outbox. The API key is only ever sent in the Authorization header and never logged."""
import html
import logging
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..models import CallSettings, Company, EmailLog, Output
from ..voice.points import DEPARTMENT

log = logging.getLogger(__name__)
TESTING_ONLY = "Email can only go to your Resend account email until a domain is verified."
DONE = ("sent", "outbox")
MAX_TRIES = 3


def _e(text: Any) -> str:
    return html.escape(str(text))


def block_html(b: dict[str, Any]) -> str:
    kind = b.get("type")
    if kind == "heading":
        return f'<h3 style="font:600 18px/1.3 Arial,sans-serif;margin:24px 0 6px">{_e(b["text"])}</h3>'
    if kind == "text":
        return f'<p style="margin:0 0 12px">{_e(b["text"])}</p>'
    if kind == "list":
        return "<ul style=\"margin:0 0 12px;padding-left:20px\">" + "".join(f"<li>{_e(i)}</li>" for i in b.get("items", [])) + "</ul>"
    if kind == "steps":
        return "<ol style=\"margin:0 0 12px;padding-left:20px\">" + "".join(
            f"<li style=\"margin-bottom:8px\"><b>{_e(i.get('title', ''))}</b><br>{_e(i.get('detail', ''))}</li>" for i in b.get("items", [])) + "</ol>"
    if kind == "canvas":
        return "".join(f"<p style=\"margin:0 0 10px\"><b>{_e(c.get('title', ''))}</b><br>{'<br>'.join(_e(i) for i in c.get('items', []))}</p>"
                       for c in b.get("cells", []))
    if kind == "table":
        cell = 'style="border:1px solid #D0C9BF;padding:6px 8px;text-align:left;vertical-align:top"'
        head = "".join(f"<th {cell}>{_e(h)}</th>" for h in b.get("head", []))
        rows = "".join("<tr>" + "".join(f"<td {cell}>{_e(c)}</td>" for c in r) + "</tr>" for r in b.get("rows", []))
        return f'<table style="border-collapse:collapse;margin:0 0 12px;font-size:14px"><tr>{head}</tr>{rows}</table>'
    return ""


def document_email(company: Company, output: Output) -> tuple[str, str, str]:
    """Subject, HTML and plain text with the whole document: why, how, and every block."""
    link = f"{settings.APP_URL.rstrip('/')}/documents/{output.id}"
    content = output.content or {}
    dept = DEPARTMENT.get(output.agent, output.agent)
    subject = f"For your approval: {output.title} ({company.name})"
    how = "".join(f"<li>{_e(s)}</li>" for s in content.get("how", []))
    body = "".join(block_html(b) for b in content.get("blocks", []))
    page = f"""<div style="max-width:640px;margin:0 auto;font:16px/1.6 Georgia,serif;color:#2B2926;background:#FFFEFC;padding:24px">
<p style="font:600 14px Arial,sans-serif;color:#6b655d;margin:0">OneFold, {_e(company.name)}</p>
<h1 style="font:700 26px/1.25 Arial,sans-serif;margin:8px 0 4px">{_e(output.title)}</h1>
<p style="font:14px Arial,sans-serif;color:#6b655d;margin:0 0 20px">Filed by your {_e(dept)} team, waiting for your approval.</p>
<p style="margin:0 0 24px"><a href="{_e(link)}" style="display:inline-block;background:#A83C12;color:#FFFEFC;padding:10px 16px;border-radius:6px;font:600 15px Arial,sans-serif;text-decoration:none">Open it in OneFold</a></p>
<h2 style="font:600 20px Arial,sans-serif;margin:0 0 6px">Why</h2><p style="margin:0 0 16px">{_e(content.get("why", ""))}</p>
<h2 style="font:600 20px Arial,sans-serif;margin:0 0 6px">How</h2><ol style="margin:0 0 16px;padding-left:20px">{how}</ol>
<h2 style="font:600 20px Arial,sans-serif;margin:0 0 6px">The document</h2>{body}
<p style="font:13px Arial,sans-serif;color:#6b655d;margin:28px 0 0">Approve it, or ask for changes, in the app: {_e(link)}<br>
Guidance from official sources, not legal advice. Check key steps with a CA or lawyer.</p></div>"""
    text = "\n".join([subject, "", f"Open it in OneFold: {link}", "", "Why", str(content.get("why", "")), "", "How",
                      *[f"{i}. {s}" for i, s in enumerate(content.get("how", []), 1)]])
    return subject, page, text


async def emails_of(session: AsyncSession, output_id: int) -> list[EmailLog]:
    return list(await session.scalars(select(EmailLog).where(EmailLog.output_id == output_id)))


async def can_email(session: AsyncSession, company: Company) -> bool:
    prefs = await session.get(CallSettings, company.id)
    return bool(company.email and prefs and prefs.email_opt_in)


async def post_to_resend(to: str, subject: str, page: str, text: str, http: httpx.AsyncClient | None = None) -> tuple[str, str | None, str | None]:
    """Returns (status, error, resend_id)."""
    if not settings.RESEND_API_KEY.strip():
        return "outbox", "Add RESEND_API_KEY to .env to send emails. Until then they stay in the outbox.", None
    client = http or _http
    try:
        resp = await client.post(f"{settings.RESEND_BASE_URL}/emails", headers={"Authorization": f"Bearer {settings.RESEND_API_KEY.strip()}"},
                                 json={"from": settings.RESEND_FROM, "to": [to], "subject": subject, "html": page, "text": text})
    except httpx.TransportError:
        return "failed", "Could not reach Resend. Check your internet connection.", None
    if resp.status_code < 300:
        return "sent", None, (resp.json() or {}).get("id")
    try:
        message = str((resp.json() or {}).get("message", ""))
    except ValueError:
        message = ""
    if resp.status_code == 403 and ("testing emails" in message.lower() or "own email" in message.lower()):
        return "outbox", TESTING_ONLY, None
    if resp.status_code in (401, 403):
        return "failed", "Resend did not accept the API key. Check RESEND_API_KEY in .env.", None
    if resp.status_code == 429:
        return "failed", "Resend is busy. The email will be tried again shortly.", None
    return "failed", f"Resend could not send the email{': ' + message if message else ''}.", None


async def email_document(session: AsyncSession, company: Company, output: Output, trigger: str) -> EmailLog | None:
    """Sends the document once. Returns the row that covers it (new or earlier), or None when emails are off."""
    if not await can_email(session, company):
        return None
    earlier = await emails_of(session, output.id)
    done = next((e for e in earlier if e.status in DONE), None)
    if done or len(earlier) >= MAX_TRIES:
        return done
    subject, page, text = document_email(company, output)
    status, error, resend_id = await post_to_resend(company.email, subject, page, text)
    row = EmailLog(company_id=company.id, output_id=output.id, trigger=trigger, to=company.email, subject=subject, html=page,
                   status=status, error=error, resend_id=resend_id)
    session.add(row)
    await session.commit()
    log.info("Email for document %s: %s", output.id, status)
    return row


async def email_waiting_documents(session: AsyncSession) -> int:
    """The watchdog's pass: every waiting document of every founder who asked for emails, once. Returns emails tried."""
    tried = 0
    rows = await session.execute(select(Company, Output).join(CallSettings, CallSettings.company_id == Company.id)
                                 .join(Output, Output.company_id == Company.id)
                                 .where(CallSettings.email_opt_in.is_(True), Company.email.is_not(None), Output.approval == "pending", Output.superseded.is_(False)))
    for company, output in rows.all():
        earlier = await emails_of(session, output.id)
        if any(e.status in DONE for e in earlier) or len(earlier) >= MAX_TRIES:
            continue
        await email_document(session, company, output, "filed")
        tried += 1
    return tried


def email_json(row: EmailLog) -> dict[str, Any]:
    from ..voice.base import iso
    return {"id": row.id, "output_id": row.output_id, "trigger": row.trigger, "to": row.to, "subject": row.subject, "html": row.html,
            "status": row.status, "error": row.error, "created_at": iso(row.created_at)}


_http = httpx.AsyncClient(timeout=20)
