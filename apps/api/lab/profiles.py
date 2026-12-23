"""My Lab (private), public profiles, the inbox and community-wide numbers."""
from fastapi import APIRouter, HTTPException
from sqlalchemy import Connection, case, func, select

from .challenges import SUMMARY, summaries
from .db import PUBLIC, challenges, designs, follows, inbox, runs, saves, users, votes
from .deps import Db, Member, Row, Viewer
from .experiments import PUBLIC_RUNS, shape_runs

router = APIRouter(prefix="/api/v1", tags=["profiles"])


def flagged(conn: Connection, user: Row, table) -> list[Row]:
    query = (select(*SUMMARY).join(table, table.c.challenge == challenges.c.id)
             .where(table.c.user == user["id"]).order_by(table.c.created.desc()).limit(100))
    return summaries(conn, user, query)


@router.get("/me/lab")
def my_lab(conn: Db, user: Member) -> Row:
    mine = summaries(conn, user, select(*SUMMARY).where(challenges.c.author == user["id"])
                     .order_by(challenges.c.created.desc()))
    my_runs = shape_runs(conn, user, [runs.c.performer == user["id"]])
    titles = dict(conn.execute(select(challenges.c.id, challenges.c.title)
                               .where(challenges.c.id.in_([r["challenge"] for r in my_runs]))).all())
    return dict(briefs=mine, saved=flagged(conn, user, saves), following=flagged(conn, user, follows),
                voted=flagged(conn, user, votes),
                runs=[dict(r, challenge_title=titles.get(r["challenge"], "")) for r in my_runs])


@router.get("/me/inbox")
def my_inbox(conn: Db, user: Member) -> Row:
    rows = conn.execute(select(inbox).where(inbox.c.user == user["id"]).order_by(inbox.c.id.desc()).limit(50))
    items = [dict(r) for r in rows.mappings()]
    return dict(items=items, unread=sum(not i["read"] for i in items))


@router.post("/me/inbox/read", status_code=204)
def mark_read(conn: Db, user: Member) -> None:
    conn.execute(inbox.update().where(inbox.c.user == user["id"]).values(read=True))


def credits():
    """Reputation comes from accepted work, weighted toward independent repeats. Votes never count."""
    accepted = func.sum(case((runs.c.repeat_of.is_(None), 1), else_=0)).label("results")
    repeats = func.sum(case((runs.c.repeat_of.is_not(None), 1), else_=0)).label("repeats")
    return (select(users.c.handle, users.c.role, accepted, repeats)
            .join(runs, runs.c.performer == users.c.id)
            .where(runs.c.state.in_(PUBLIC_RUNS), users.c.status == "active").group_by(users.c.id))


@router.get("/users/{handle}")
def profile(handle: str, conn: Db, user: Viewer) -> Row:
    """Public profiles show published work only: no drafts, saves, votes or pending runs."""
    person = conn.execute(select(users).where(users.c.handle == handle.lower(), users.c.status == "active")
                          ).mappings().first()
    if not person:
        raise HTTPException(404, "Maker not found.")
    briefs = summaries(conn, user, select(*SUMMARY).where(challenges.c.author == person["id"],
                                                          challenges.c.status.in_(PUBLIC)))
    public_runs = shape_runs(conn, None, [runs.c.performer == person["id"]])
    titles = dict(conn.execute(select(challenges.c.id, challenges.c.title)
                               .where(challenges.c.id.in_([r["challenge"] for r in public_runs]))).all())
    made = conn.execute(select(designs.c.id, designs.c.title, designs.c.challenge, designs.c.approach)
                        .join(challenges, challenges.c.id == designs.c.challenge)
                        .where(designs.c.owner == person["id"], challenges.c.status.in_(PUBLIC))).mappings().all()
    return dict(handle=person["handle"], role=person["role"], bio=person["bio"], joined=person["created"],
                briefs=briefs, designs=[dict(d) for d in made],
                runs=[dict(r, challenge_title=titles.get(r["challenge"], "")) for r in public_runs],
                results=sum(not r["repeat_of"] for r in public_runs),
                repeats=sum(bool(r["repeat_of"]) for r in public_runs))


@router.get("/leaderboard")
def leaderboard(conn: Db) -> list[Row]:
    rows = [dict(r) for r in conn.execute(credits()).mappings()]
    for r in rows:
        r["score"] = r["results"] + 3 * r["repeats"]
    return sorted(rows, key=lambda r: (-r["score"], r["handle"]))[:25]


@router.get("/stats")
def stats(conn: Db) -> Row:
    """The north star is challenges with an independently repeated result, not popularity."""
    by_status = dict(conn.execute(select(challenges.c.status, func.count()).where(challenges.c.status.in_(PUBLIC))
                                  .group_by(challenges.c.status)).all())
    return dict(challenges=sum(by_status.values()), testing=by_status.get("testing", 0),
                replicated=by_status.get("replicated", 0),
                runs=conn.scalar(select(func.count()).select_from(runs).where(runs.c.state.in_(PUBLIC_RUNS))),
                makers=conn.scalar(select(func.count()).select_from(users).where(users.c.status == "active")))
