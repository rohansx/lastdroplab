"""Shared request plumbing: connection, identity, roles, rate limits, audit and notifications."""
import os
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from typing import Annotated, Any, Iterator

from fastapi import Depends, HTTPException, Request
from pydantic import StringConstraints
from sqlalchemy import Connection, func, select

from .db import (PUBLIC, TESTING, audit, challenges, engine, follows, hits, inbox, insert_ignore, sessions,
                 side_engine, users)

COOKIE = "ldl_session"
TRUST_FORWARDED = os.getenv("LDL_TRUST_FORWARDED") == "1"
Row = dict[str, Any]


def text(limit: int, minimum: int = 1) -> Any:
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=minimum, max_length=limit)]


def now() -> datetime:
    return datetime.now(timezone.utc)


def digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


def db() -> Iterator[Connection]:
    with engine.begin() as conn:
        yield conn


# scope="function" commits before the response is sent, so a client that refetches at once sees its own write
# and a failed commit is reported as a failure.
Db = Annotated[Connection, Depends(db, scope="function")]


def viewer(request: Request, conn: Db) -> Row | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    row = conn.execute(
        select(users).join(sessions, sessions.c.user == users.c.id)
        .where(sessions.c.token == digest(token), sessions.c.expires > now(), users.c.status == "active")
    ).mappings().first()
    return dict(row) if row else None


Viewer = Annotated[Row | None, Depends(viewer)]


def member(user: Viewer) -> Row:
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


Member = Annotated[Row, Depends(member)]
REQUIRE_VERIFIED = os.getenv("LDL_REQUIRE_VERIFIED", "") == "1"


def contributor(user: Member) -> Row:
    """Anything that adds to the public record. With LDL_REQUIRE_VERIFIED=1 the email address must be confirmed first."""
    if REQUIRE_VERIFIED and not user["verified"]:
        raise HTTPException(403, "Confirm your email address first. The link is in your inbox, or resend it from My lab.")
    if user["oidc_sub"] and user["handle"].startswith("new-"):     # auth.UNNAMED
        raise HTTPException(403, "Pick your handle first, at /welcome. It is the name your work appears under.")
    return user


Contributor = Annotated[Row, Depends(contributor)]


def is_reviewer(user: Row | None) -> bool:
    return bool(user) and user["role"] in ("reviewer", "admin")


def reviewer(user: Member) -> Row:
    if not is_reviewer(user):
        raise HTTPException(403, "Reviewers only.")
    return user


Reviewer = Annotated[Row, Depends(reviewer)]


def admin(user: Member) -> Row:
    if user["role"] != "admin":
        raise HTTPException(403, "Admins only.")
    return user


Admin = Annotated[Row, Depends(admin)]



def client(request: Request) -> str:
    """The caller's address, for rate limits.

    X-Forwarded-For is believed only with LDL_TRUST_FORWARDED=1, which is for deployments behind a proxy that
    overwrites it. The Next.js rewrite passes a visitor's own header through untouched, so without that proxy
    the header is ignored and every visitor shares one address: stricter, never spoofable.
    """
    peer = request.client.host if request.client else "unknown"
    forwarded = request.headers.get("x-forwarded-for", "") if TRUST_FORWARDED else ""
    return forwarded.split(",")[-1].strip() or peer


def limit(who: Row | str, action: str, count: int, seconds: int) -> None:
    """`who` is a signed-in user, or any string key such as an email or address for anonymous callers."""
    if TESTING:
        return
    key, t = who if isinstance(who, str) else who["id"], now()
    same = (hits.c.key == key, hits.c.action == action)
    # Its own short transaction: the count is shared by every API process and survives a request that fails.
    with side_engine.begin() as conn:
        if conn.dialect.name == "postgresql":   # one counter at a time, or a parallel burst all reads "under the limit"
            conn.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"{key}|{action}"))))
        conn.execute(hits.delete().where(*same, hits.c.at <= t - timedelta(seconds=seconds)))
        oldest, used = conn.execute(select(func.min(hits.c.at), func.count()).where(*same)).one()
        if used < count:
            conn.execute(hits.insert().values(key=key, action=action, at=t))
            return
    if oldest.tzinfo is None:   # SQLite hands back naive UTC
        oldest = oldest.replace(tzinfo=timezone.utc)
    retry = max(1, int((oldest + timedelta(seconds=seconds) - t).total_seconds()) + 1)
    raise HTTPException(429, "Slow down a little and try again.", headers={"Retry-After": str(retry)})


def log(conn: Connection, actor: Row, action: str, target: str, detail: str = "") -> None:
    conn.execute(audit.insert().values(actor=actor["id"], action=action, target=target, detail=detail))


def notify(conn: Connection, challenge: str, event: str, message: str, link: str,
           skip: str | None = None, also: tuple[str, ...] = ()) -> None:
    """Tell followers (and anyone in `also`) once per event. Muted follows and the actor are skipped."""
    people = set(conn.scalars(select(follows.c.user).where(follows.c.challenge == challenge, ~follows.c.muted)))
    for user in (people | set(also)) - {skip}:
        insert_ignore(conn, inbox, user=user, event=event, text=message, link=link)


def get_challenge(conn: Connection, cid: str, user: Row | None = None, public_only: bool = False) -> Row:
    """Fetch a challenge the viewer may see. Unpublished or taken-down work is visible to its author and reviewers only."""
    row = conn.execute(select(challenges).where(challenges.c.id == cid)).mappings().first()
    visible = row and (row["status"] in PUBLIC or (not public_only and (
(row["status"] == "archived" and row["published"]) or is_reviewer(user) or (user and user["id"] == row["author"]))))
    if not visible:
        raise HTTPException(404, "Challenge not found.")
    return dict(row)
