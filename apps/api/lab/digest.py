"""Email each maker the updates they have not seen yet. Run it from cron: `python -m lab.digest`.

Only confirmed addresses that have not opted out are mailed, each update is mailed once, and every
message carries a one-click unsubscribe link.
"""
import logging
from datetime import timedelta
from secrets import token_urlsafe

from sqlalchemy import select

from . import mail
from .db import TESTING, bootstrap, engine, hits, inbox, sessions, tokens, users
from .deps import digest, now

logger = logging.getLogger("lab.digest")


def run() -> int:
    """Returns how many emails went out."""
    if not (mail.SMTP_URL or TESTING):
        logger.warning("No LDL_SMTP_URL set, so no digest was sent. Updates stay queued.")
        return 0
    sent = 0
    with engine.begin() as conn:   # this is the one scheduled job, so it also sweeps out what has expired
        conn.execute(tokens.delete().where(tokens.c.expires <= now()))
        conn.execute(sessions.delete().where(sessions.c.expires <= now()))
        # Rate-limit rows can hold an address. No limit looks back further than a day.
        conn.execute(hits.delete().where(hits.c.at <= now() - timedelta(days=1)))
    with engine.connect() as conn:
        waiting = select(inbox.c.user).where(~inbox.c.read, ~inbox.c.mailed).distinct()
        people = conn.execute(select(users.c.id, users.c.email, users.c.handle).where(
            users.c.id.in_(waiting), users.c.verified, users.c.email_updates, users.c.status == "active")).all()
    for uid, email, handle in people:
        try:   # one maker at a time, so one failure does not hold back the rest
            sent += deliver(uid, email, handle)
        except Exception:
            logger.exception("Digest failed for %s", handle)
    return sent


def deliver(uid: str, email: str, handle: str) -> bool:
    # Claim the updates and commit before talking to the mail server: two overlapping runs cannot both take
    # them, and no database lock is held while the network is slow.
    with engine.begin() as conn:
        rows = sorted(conn.execute(inbox.update().where(inbox.c.user == uid, ~inbox.c.read, ~inbox.c.mailed)
                                   .values(mailed=True).returning(inbox.c.id, inbox.c.text, inbox.c.link)).all(),
                      reverse=True)
        if not rows:
            return False
        # Its own token per email (not `issue`, which keeps one per purpose), so older emails still unsubscribe.
        token = token_urlsafe(32)
        conn.execute(tokens.insert().values(token=digest(token), user=uid, purpose="unsub",
                                            expires=now() + timedelta(days=90)))
    lines = "\n\n".join(f"- {text}\n  {mail.SITE}{link}" for _, text, link in rows[:10])
    more = f"\n\nAnd {len(rows) - 10} more in My lab: {mail.SITE}/me" if len(rows) > 10 else ""
    ok = mail.send(email, f"{len(rows)} new {'update' if len(rows) == 1 else 'updates'} from Last Drop Lab",
                   f"Hi @{handle},\n\n{lines}{more}\n\nStop these emails: {mail.SITE}/unsubscribe?token={token}")
    if not ok:   # hand them back for the next run
        with engine.begin() as conn:
            conn.execute(inbox.update().where(inbox.c.id.in_([r[0] for r in rows])).values(mailed=False))
    return ok


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    bootstrap()
    logger.info("Sent %d digest emails.", run())
