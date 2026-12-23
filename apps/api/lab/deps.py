"""Shared request plumbing: connection, identity, roles, rate limits, audit and notifications."""
import os
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from hashlib import sha256
from typing import Annotated, Any, Iterator

from fastapi import Depends, HTTPException, Request
from pydantic import StringConstraints
from sqlalchemy import Connection, select

from .db import PUBLIC, audit, challenges, engine, follows, inbox, insert_ignore, sessions, users

COOKIE = "ldl_session"
TESTING = bool(os.getenv("LDL_TESTING"))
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


Db = Annotated[Connection, Depends(db)]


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

# ponytail: in-process sliding window; move to Redis or the database when there is more than one API process.
_hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def limit(user: Row, action: str, count: int, seconds: int) -> None:
    if TESTING:
        return
    hits, t = _hits[(user["id"], action)], time.monotonic()
    while hits and hits[0] <= t - seconds:
        hits.popleft()
    if len(hits) >= count:
        retry = int(hits[0] + seconds - t) + 1
        raise HTTPException(429, "Slow down a little and try again.", headers={"Retry-After": str(retry)})
    hits.append(t)


def log(conn: Connection, actor: Row, action: str, target: str, detail: str = "") -> None:
    conn.execute(audit.insert().values(actor=actor["id"], action=action, target=target, detail=detail))


def notify(conn: Connection, challenge: str, event: str, message: str, link: str,
           skip: str | None = None, also: tuple[str, ...] = ()) -> None:
    """Tell followers (and anyone in `also`) once per event. Muted follows and the actor are skipped."""
    people = set(conn.scalars(select(follows.c.user).where(follows.c.challenge == challenge, ~follows.c.muted)))
    for user in (people | set(also)) - {skip}:
        insert_ignore(conn, inbox, user=user, event=event, text=message, link=link)


def get_challenge(conn: Connection, cid: str, user: Row | None = None, public_only: bool = False) -> Row:
    """Fetch a challenge the viewer may see. Unpublished work is visible to its author and reviewers only."""
    row = conn.execute(select(challenges).where(challenges.c.id == cid)).mappings().first()
    visible = row and (row["status"] in PUBLIC or (not public_only and (
        row["status"] == "archived" or is_reviewer(user) or (user and user["id"] == row["author"]))))
    if not visible:
        raise HTTPException(404, "Challenge not found.")
    return dict(row)
