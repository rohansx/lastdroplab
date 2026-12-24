"""Email each maker the updates they have not seen yet. Run it from cron: `python -m lab.digest`.

Only confirmed addresses that have not opted out are mailed, each update is mailed once, and every
message carries a one-click unsubscribe link.
"""
import logging
from datetime import timedelta
from secrets import token_urlsafe

from sqlalchemy import select

from . import mail
from .db import bootstrap, engine, inbox, tokens, users
from .deps import digest, now

logger = logging.getLogger("lab.digest")


def run() -> int:
    """Returns how many emails went out."""
    sent = 0
    with engine.begin() as conn:   # this is the one scheduled job, so it also sweeps out expired emailed links
        conn.execute(tokens.delete().where(tokens.c.expires <= now()))
    with engine.connect() as conn:
        waiting = select(inbox.c.user).where(~inbox.c.read, ~inbox.c.mailed).distinct()
        people = conn.execute(select(users.c.id, users.c.email, users.c.handle).where(
            users.c.id.in_(waiting), users.c.verified, users.c.email_updates, users.c.status == "active")).all()
    for uid, email, handle in people:
        with engine.begin() as conn:   # one maker per transaction, so one failure does not hold back the rest
            rows = conn.execute(select(inbox).where(inbox.c.user == uid, ~inbox.c.read, ~inbox.c.mailed)
                                .order_by(inbox.c.id.desc())).mappings().all()
            if not rows:
                continue
            # Its own token per email (not `issue`, which keeps one per purpose), so older emails still unsubscribe.
            token = token_urlsafe(32)
            conn.execute(tokens.insert().values(token=digest(token), user=uid, purpose="unsub",
                                                expires=now() + timedelta(days=90)))
            lines = "\n\n".join(f"- {r['text']}\n  {mail.SITE}{r['link']}" for r in rows[:10])
            more = f"\n\nAnd {len(rows) - 10} more in My lab: {mail.SITE}/me" if len(rows) > 10 else ""
            mail.send(email, f"{len(rows)} new {'update' if len(rows) == 1 else 'updates'} from Last Drop Lab",
                      f"Hi @{handle},\n\n{lines}{more}\n\n"
                      f"Stop these emails: {mail.SITE}/unsubscribe?token={token}")
            conn.execute(inbox.update().where(inbox.c.id.in_([r["id"] for r in rows])).values(mailed=True))
            sent += 1
    return sent


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    bootstrap()
    logger.info("Sent %d digest emails.", run())
