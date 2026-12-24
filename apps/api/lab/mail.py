"""Outgoing email: SMTP when configured, otherwise the server log so local development needs no mail server."""
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import unquote, urlsplit

from .db import TESTING

logger = logging.getLogger("lab.mail")
SMTP_URL = os.getenv("LDL_SMTP_URL", "")                 # smtp://user:password@host:587 (STARTTLS) or smtps://…:465
SENDER = os.getenv("LDL_MAIL_FROM", "Last Drop Lab <no-reply@localhost>")
SITE = os.getenv("LDL_SITE_URL", "http://127.0.0.1:3000").rstrip("/")
outbox: list[dict[str, str]] = []                        # filled only under LDL_TESTING, for the test suites


def send(to: str, subject: str, body: str) -> bool:
    """True when the message was handed to a mail server (or to the test outbox)."""
    if TESTING:
        outbox.append(dict(to=to, subject=subject, body=body))
        del outbox[:-50]
        return True
    if not SMTP_URL:
        logger.warning("No LDL_SMTP_URL set, so this email was not sent.\nTo: %s\nSubject: %s\n\n%s", to, subject, body)
        return False
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = SENDER, to, subject
    message.set_content(body)
    url = urlsplit(SMTP_URL)
    try:
        # ponytail: sent after the response with a short timeout; move to a queue when volume makes this a bottleneck.
        port, tls = url.port or (465 if url.scheme == "smtps" else 587), ssl.create_default_context()   # verifies the server
        with (smtplib.SMTP_SSL(url.hostname, port, timeout=10, context=tls) if url.scheme == "smtps"
              else smtplib.SMTP(url.hostname, port, timeout=10)) as server:
            if url.scheme != "smtps":
                server.ehlo()
                if server.has_extn("starttls"):
                    server.starttls(context=tls)
                elif url.hostname not in ("127.0.0.1", "localhost", "::1"):
                    raise smtplib.SMTPException("The mail server does not offer TLS; refusing to send in the clear.")
            if url.username:
                server.login(unquote(url.username), unquote(url.password or ""))
            server.send_message(message)
        return True
    except (OSError, smtplib.SMTPException):
        logger.exception("Could not send email to %s", to)   # the visitor can ask for the link again
        return False
