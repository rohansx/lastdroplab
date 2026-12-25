"""My Lab (private), public profiles, the inbox and community-wide numbers."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import Connection, case, func, select

from .challenges import SUMMARY, summaries
from .db import PUBLIC, audit, challenges, designs, events, follows, inbox, insert_ignore, reports, runs, saves, users, votes
from .deps import Db, Member, Reviewer, Row, Viewer, client, digest, limit, now, text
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
                invited=conn.scalar(select(func.count()).select_from(users).where(
                    users.c.invited_by == user["id"], users.c.verified, users.c.status == "active")),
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
            .where(runs.c.state.in_(PUBLIC_RUNS), runs.c.params.is_(None),   # a model run is one click, not work
                   users.c.status == "active").group_by(users.c.id))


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


@router.get("/findings")
def findings(conn: Db, challenge: str | None = None) -> list[Row]:
    """The newest confirmed results: the best original run on each replicated challenge that a different
    maker repeated and agreed with. This is the lab's actual output, so the home page leads with it."""
    out = []
    which = (challenges.c.id == challenge,) if challenge else ()   # one challenge, for its share text
    recent = conn.execute(select(challenges.c.id, challenges.c.title).where(challenges.c.status == "replicated", *which)
                          .order_by(challenges.c.published.desc()).limit(3)).all()
    for cid, title in recent:
        rows = [r for r in shape_runs(conn, None, [runs.c.challenge == cid]) if r["ranked"] and r["kind"] == "physical"]
        agreed: dict[str, list[str]] = {}
        for r in rows:
            if r["repeat_of"] and r["agrees"]:
                agreed.setdefault(r["repeat_of"], []).append(r["performer"])
        leads = [r for r in rows if r["id"] in agreed]
        if not leads:
            continue
        lead = sorted(leads, key=lambda r: r["variant"], reverse=leads[0]["direction"] == "higher")[0]
        out.append(dict(challenge=cid, title=title, design=lead["design_title"], performer=lead["performer"],
                        improvement=lead["improvement"], percent=lead["percent"], unit=lead["unit"],
                        direction=lead["direction"], repeated_by=agreed[lead["id"]]))
    return out


@router.get("/activity")
def activity(conn: Db) -> list[Row]:
    """The latest public results, for the home page. Only reviewed runs appear."""
    rows = shape_runs(conn, None, [runs.c.state.in_(PUBLIC_RUNS)])[:6]
    titles = dict(conn.execute(select(challenges.c.id, challenges.c.title)
                               .where(challenges.c.id.in_([r["challenge"] for r in rows]))).all())
    return [dict(id=r["id"], challenge=r["challenge"], challenge_title=titles.get(r["challenge"], ""),
                 performer=r["performer"], improvement=r["improvement"], percent=r["percent"], unit=r["unit"], kind=r["kind"],
                 direction=r["direction"], repeat_of=r["repeat_of"], agrees=r["agrees"], created=r["created"])
            for r in rows]


# Each is counted once per visitor, challenge and day. The browser works out "fast" and "replayed", so no times or sessions are stored.
EVENTS = ("brief_opened", "test_started", "real_test_opened", "home_opened", "home_ready_fast", "home_changed", "home_changed_fast", "home_replayed",
          "share_tapped", "link_copied", "dare_opened", "dare_edited")


class Event(BaseModel):
    name: Literal[EVENTS]             # the rest are derived from records the server already keeps
    challenge: text(40)
    visitor: text(64, 8)


@router.post("/events", status_code=204)
def track(data: Event, conn: Db, user: Viewer, request: Request) -> None:
    """Product analytics with no comment text, identity tokens or evidence. One row per visitor, event and day."""
    limit(user or "ip:" + client(request), "event", 200, 3600)
    who = digest(user["id"] if user else "guest:" + data.visitor)
    insert_ignore(conn, events, name=data.name, challenge=data.challenge, visitor=who, day=now().date().isoformat())


@router.get("/review/metrics")
def metrics(conn: Db, user: Reviewer) -> Row:
    """The weekly numbers from the product overview: conversion, first results, repeats and open reports."""
    since = now() - timedelta(days=7)

    def seen(name: str) -> int:
        return conn.scalar(select(func.count()).select_from(events)
                           .where(events.c.name == name, events.c.created >= since))

    def logged(action: str) -> int:
        return conn.scalar(select(func.count()).select_from(audit)
                           .where(audit.c.action.like(action), audit.c.created >= since))

    counts = {name: seen(name) for name in EVENTS}
    share = lambda part, whole: round(100 * counts[part] / counts[whole]) if counts[whole] else None
    submitted = conn.scalar(select(func.count()).select_from(runs).where(runs.c.created >= since))
    repeats = conn.scalar(select(func.count()).select_from(runs)
                          .where(runs.c.created >= since, runs.c.repeat_of.is_not(None), runs.c.state == "accepted"))
    returning = conn.scalar(select(func.count()).select_from(
        select(runs.c.performer).group_by(runs.c.performer).having(func.count() > 1).subquery()))
    return dict(counts, run_submitted=submitted, repeat_accepted=repeats,
                report_resolved=logged("report.%"), returning_makers=returning,
                invited_signups=conn.scalar(select(func.count()).select_from(users).where(
                    users.c.created >= since, users.c.invited_by.is_not(None), users.c.verified,
                    users.c.status == "active")),
                unresolved_reports=conn.scalar(select(func.count()).select_from(reports)
                                               .where(reports.c.state == "open")),
                brief_to_test=share("test_started", "brief_opened"), ready=share("home_ready_fast", "home_opened"), activation=share("home_changed_fast", "home_opened"),
                replay=share("home_replayed", "home_changed"), dare_edits=share("dare_edited", "dare_opened"))
