"""Catalogue, briefs and the three distinct signals: vote (work on this), follow (tell me), save (private)."""
import re
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import Connection, Table, and_, case, exists, func, literal, or_, select

from .db import (CATEGORIES, PUBLIC, assets, challenges, comments, follows, insert_ignore, protocols, runs, saves, users,
                 votes)
from . import templates
from .deps import Db, Contributor, Row, Viewer, get_challenge, is_reviewer, limit, log, text

router = APIRouter(prefix="/api/v1/challenges", tags=["challenges"])
Category = Literal["Kitchen", "Bathroom", "Home", "Outdoors", "Other"]


def _count(table: Table, *where):
    return select(func.count()).select_from(table).where(table.c.challenge == challenges.c.id, *where).correlate(challenges).scalar_subquery()


VOTES = _count(votes).label("votes")
COMMENTS = _count(comments, comments.c.state == "visible").label("comments")
RUNS = _count(runs, runs.c.state.in_(("accepted", "conflict", "pending"))).label("runs")
LATEST = (select(func.max(protocols.c.version)).where(protocols.c.challenge == challenges.c.id)
          .correlate(challenges).scalar_subquery())
# The headline number follows the ranking rule: accepted physical runs under the current method,
# with enough pairs and approved evidence.
BEST = (select(func.max(runs.c.percent)).select_from(runs.join(protocols, protocols.c.id == runs.c.protocol))
        .where(runs.c.challenge == challenges.c.id, runs.c.state == "accepted", runs.c.kind == "physical",
               protocols.c.version == LATEST, runs.c.pairs_n >= protocols.c.min_pairs,
               or_(~protocols.c.evidence_required,
                   exists().where(assets.c.run == runs.c.id, assets.c.state == "approved")))
        .correlate(challenges).scalar_subquery().label("best_percent"))
AUTHOR = select(users.c.handle).where(users.c.id == challenges.c.author).correlate(challenges).scalar_subquery().label("author_handle")
def _current(column):
    """A column of the method in force now."""
    return (select(column).where(protocols.c.challenge == challenges.c.id, protocols.c.version == LATEST)
            .correlate(challenges).scalar_subquery())


WATCH = ("10",)   # simulated water in the browser, with nothing for the server to score
PLAYABLE = func.coalesce(_current(protocols.c.template).in_(tuple(templates.TEMPLATES)), False) | challenges.c.id.in_(WATCH)
SUMMARY = [challenges, VOTES, COMMENTS, RUNS, BEST, AUTHOR, PLAYABLE.label("playable"), _current(protocols.c.min_pairs).label("min_pairs")]


def mine(conn: Connection, table: Table, user: Row | None) -> set[str]:
    if not user:
        return set()
    return set(conn.scalars(select(table.c.challenge).where(table.c.user == user["id"])))


def summaries(conn: Connection, user: Row | None, query) -> list[Row]:
    voted, saved, followed = (mine(conn, t, user) for t in (votes, saves, follows))
    return [dict(row, playable=bool(row["playable"]), voted=row["id"] in voted, saved=row["id"] in saved, following=row["id"] in followed)
            for row in conn.execute(query).mappings()]


@router.get("")
def catalog(conn: Db, user: Viewer, q: str = "", category: str = "", status: str = "", playable: bool = False,
            sort: Literal["featured", "newest", "votes", "discussed", "replication"] = "featured",
            cursor: int = Query(0, ge=0), size: int = Query(20, ge=1, le=50)) -> Row:
    where = [challenges.c.status.in_(PUBLIC)]
    if category in CATEGORIES:
        where.append(challenges.c.category == category)
    if status in PUBLIC:
        where.append(challenges.c.status == status)
    if playable:
        where.append(PLAYABLE)
    if sort == "replication":
        where.append(challenges.c.status == "testing")
    for word in q.lower().split()[:6]:
        like = "%" + word.replace("%", "").replace("_", "") + "%"
        where.append(or_(*(func.lower(c).like(like) for c in
                           (challenges.c.title, challenges.c.category, challenges.c.brief, challenges.c.metric))))
    recent = [challenges.c.published.desc(), challenges.c.id.desc()]
    # Featured leads with the illustrated experiments, then the numbered archive, then member briefs.
    order = {"featured": [challenges.c.scene.is_(None), challenges.c.legacy.is_(None), challenges.c.legacy, *recent], "newest": recent,
             "votes": [VOTES.desc(), *recent], "discussed": [COMMENTS.desc(), *recent],
             "replication": [VOTES.desc(), *recent]}[sort]
    total = conn.scalar(select(func.count()).select_from(challenges).where(*where))
    # ponytail: offset cursor; switch to keyset pagination if the catalogue grows past a few thousand.
    items = summaries(conn, user, select(*SUMMARY).where(*where).order_by(*order).offset(cursor).limit(size))
    return dict(items=items, total=total, next_cursor=cursor + size if cursor + size < total else None)


COMMON = set("""a about and any are but can could did does for from get has have how into its make more much not off our out
over should stop than that the them then there this too was what when where which who why will with without would you your""".split())


def similar(conn: Connection, title: str, exclude: str = "") -> list[Row]:
    # ponytail: word-overlap duplicate check; use trigram or embedding search if this misses real duplicates.
    words = [w for w in re.findall(r"[a-z]{3,}", title.lower()) if w not in COMMON][:6]
    if not words:
        return []
    hits = [func.lower(challenges.c.title).like(f"%{w}%") for w in words]
    closest = sum((case((hit, 1), else_=0) for hit in hits), literal(0))   # most shared words first
    rows = conn.execute(select(challenges.c.id, challenges.c.title, challenges.c.category)
                        .where(or_(*hits), challenges.c.status.in_(PUBLIC), challenges.c.id != exclude)
                        .order_by(closest.desc(), challenges.c.legacy.is_(None), challenges.c.legacy, challenges.c.id)
                        .limit(5))
    return [dict(r) for r in rows.mappings()]


@router.get("/similar")
def duplicates(conn: Db, title: str = "") -> list[Row]:
    return similar(conn, title)


class Plan(BaseModel):
    """The eight plan fields. All optional: an open question is worth saving before the details are known."""
    model_config = ConfigDict(extra="forbid")
    engine: text(400, 0) = ""
    model: text(400, 0) = ""
    adjustable: text(400, 0) = ""
    constraints: text(400, 0) = ""
    baseline: text(400, 0) = ""
    scoring: text(400, 0) = ""
    simulation: text(400, 0) = ""
    verification: text(400, 0) = ""


class Brief(BaseModel):
    title: text(100, 3)
    category: Category
    brief: text(1200)
    metric: text(100, 0) = ""
    method: text(1200, 0) = ""
    help_wanted: bool = False
    plan: Plan | None = None
    scene: dict | None = None   # a Sketch Engine scene; drawings are never free-form markup

    @field_validator("plan")
    @classmethod
    def blank_is_none(cls, plan):
        return plan if plan and any(plan.model_dump().values()) else None

    @field_validator("scene", mode="before")
    @classmethod
    def registered(cls, scene):
        try:
            return scene if scene is None else templates.check_scene(scene)
        except templates.Invalid as problem:
            raise ValueError(str(problem))


@router.post("", status_code=201)
def create(data: Brief, conn: Db, user: Contributor) -> Row:
    limit(user, "brief", 5, 86400)
    values = data.model_dump()
    if not values["metric"]:
        values["help_wanted"] = True   # plain-language path: a reviewer helps define the measurement
    cid = conn.execute(challenges.insert().values(author=user["id"], status="draft", **values)).inserted_primary_key[0]
    return dict(id=cid, duplicates=similar(conn, data.title, cid))


def own_draft(conn: Connection, cid: str, user: Row) -> Row:
    row = get_challenge(conn, cid, user)
    if row["author"] != user["id"]:
        raise HTTPException(403, "Only the author can change this brief.")
    if row["status"] != "draft":
        raise HTTPException(409, "This brief is no longer a draft.")
    return row


@router.patch("/{cid}")
def edit(cid: str, data: Brief, conn: Db, user: Contributor) -> Row:
    own_draft(conn, cid, user)
    conn.execute(challenges.update().where(challenges.c.id == cid).values(**data.model_dump()))
    return dict(id=cid, duplicates=similar(conn, data.title, cid))


@router.post("/{cid}/submit")
def submit(cid: str, conn: Db, user: Contributor) -> Row:
    own_draft(conn, cid, user)
    conn.execute(challenges.update().where(challenges.c.id == cid).values(status="submitted", review_note=""))
    log(conn, user, "challenge.submit", cid)
    return dict(id=cid, status="submitted")


@router.delete("/{cid}", status_code=204)
def discard(cid: str, conn: Db, user: Contributor) -> None:
    own_draft(conn, cid, user)
    conn.execute(challenges.delete().where(challenges.c.id == cid))


@router.post("/{cid}/fork", status_code=201)
def fork(cid: str, conn: Db, user: Contributor) -> Row:
    """Copy a public brief into a new private draft. Votes, results and verification are never inherited."""
    source = get_challenge(conn, cid, user, public_only=True)
    limit(user, "brief", 5, 86400)
    fid = conn.execute(challenges.insert().values(
        author=user["id"], status="draft", parent=cid, title=(source["title"][:92] + " · fork"),
        **{k: source[k] for k in ("category", "metric", "brief", "method", "scene", "plan")})).inserted_primary_key[0]
    return dict(id=fid)


def active_protocol(conn: Connection, cid: str) -> Row | None:
    row = conn.execute(select(protocols).where(protocols.c.challenge == cid)
                       .order_by(protocols.c.version.desc()).limit(1)).mappings().first()
    return dict(row) if row else None


def model(name: str) -> Row | None:
    from . import compute   # it imports this module
    found = templates.describe(name)
    return found and dict(found, available=not found["modes"] or bool(compute.DAILY_BUDGET and compute.TOTAL_BUDGET))


@router.get("/{cid}")
def detail(cid: str, conn: Db, user: Viewer) -> Row:
    row = get_challenge(conn, cid, user)
    item = summaries(conn, user, select(*SUMMARY).where(challenges.c.id == cid))[0]
    muted = user and conn.scalar(select(follows.c.muted).where(follows.c.challenge == cid,
                                                               follows.c.user == user["id"]))
    protocol = active_protocol(conn, cid)
    parent = item["parent"] and conn.execute(select(challenges.c.id, challenges.c.title, challenges.c.status)
                                             .where(challenges.c.id == item["parent"])).mappings().first()
    merged = item["merged_into"] and conn.execute(select(challenges.c.id, challenges.c.title, challenges.c.status)
                                                  .where(challenges.c.id == item["merged_into"])).mappings().first()
    return dict(item, plan=row["plan"], protocol=protocol, muted=bool(muted),
                merged=dict(id=merged["id"], title=merged["title"]) if merged and merged["status"] in PUBLIC else None,
                parent=dict(id=parent["id"], title=parent["title"]) if parent and parent["status"] in PUBLIC else None,
                model=model(protocol["template"]) if protocol and item["status"] in PUBLIC else None,
                can=dict(edit=bool(user) and user["id"] == item["author"] and item["status"] == "draft",
                         review=is_reviewer(user), participate=item["status"] in PUBLIC))


def _flag(table: Table, path: str, action: str):
    """PUT ensures the row exists, DELETE removes it. Retrying either never toggles."""
    def handler(cid: str, request: Request, conn: Db, user: Contributor) -> Row:
        row = get_challenge(conn, cid, user, public_only=True)
        if table is votes:
            limit(user, "vote", 30, 60)
            if row["author"] == user["id"]:
                raise HTTPException(403, "You cannot upvote your own brief.")
        on = request.method == "PUT"
        if on:
            insert_ignore(conn, table, challenge=cid, user=user["id"])
        else:
            conn.execute(table.delete().where(and_(table.c.challenge == cid, table.c.user == user["id"])))
        count = conn.scalar(select(func.count()).select_from(table).where(table.c.challenge == cid))
        return {action: on, "count": count}
    for method in (router.put, router.delete):
        method("/{cid}/" + path, name=f"{path}-{method.__name__}")(handler)


_flag(votes, "vote", "voted")
_flag(follows, "follow", "following")
_flag(saves, "save", "saved")


class Mute(BaseModel):
    muted: bool


@router.patch("/{cid}/follow")
def mute(cid: str, data: Mute, conn: Db, user: Contributor) -> Row:
    conn.execute(follows.update().where(follows.c.challenge == cid, follows.c.user == user["id"])
                 .values(muted=data.muted))
    return dict(muted=data.muted)
