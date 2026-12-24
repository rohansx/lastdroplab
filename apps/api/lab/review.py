"""The review desk: publishing briefs, accepting runs, resolving reports and assigning roles."""
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Connection, func, literal, or_, select

from .challenges import AUTHOR, active_protocol, similar
from .db import (assets, audit, challenges, comments, follows, inbox, insert_ignore, new_id, protocol_defaults, protocols,
                 reports, runs, sessions, users)
from .discussion import reported
from .deps import Admin, Db, Reviewer, Row, get_challenge, log, notify, text
from .experiments import shape_runs

router = APIRouter(prefix="/api/v1/review", tags=["review"])


def tell(conn: Connection, user_id: str | None, event: str, message: str, link: str) -> None:
    if user_id:
        insert_ignore(conn, inbox, user=user_id, event=event, text=message, link=link)


@router.get("/queue")
def queue(conn: Db, user: Reviewer) -> Row:
    briefs = conn.execute(select(challenges, AUTHOR).where(challenges.c.status == "submitted")
                          .order_by(challenges.c.created)).mappings().all()
    open_reports = conn.execute(select(reports, users.c.handle.label("reporter_handle"))
                                .join(users, users.c.id == reports.c.reporter).where(reports.c.state == "open")
                                .order_by(reports.c.created)).mappings().all()
    def about(r: Row) -> Row:
        found = reported(conn, r)
        return dict(r, excerpt=found.get("excerpt", ""), challenge=found.get("challenge", r["target"]))
    maker, first = users.alias(), users.alias()   # an admin sees who decided first, so someone else can take the appeal
    appeals = conn.execute(select(reports, maker.c.handle.label("owner_handle"), first.c.handle.label("resolver_handle"))
                           .join(maker, maker.c.id == reports.c.owner).join(first, first.c.id == reports.c.resolver)
                           .where(reports.c.state == "appealed").order_by(reports.c.created)
                           ).mappings().all() if user["role"] == "admin" else []
    pending = shape_runs(conn, user, [runs.c.state == "pending"])
    titles = dict(conn.execute(select(challenges.c.id, challenges.c.title)
                               .where(challenges.c.id.in_([r["challenge"] for r in pending]))).all())
    return dict(briefs=[dict(b, similar=similar(conn, b["title"], b["id"])) for b in briefs], reports=[about(r) for r in open_reports], appeals=[about(r) for r in appeals],
                runs=[dict(r, challenge_title=titles.get(r["challenge"], "")) for r in pending])


class BriefDecision(BaseModel):
    action: Literal["publish", "request_changes", "archive", "reopen", "merge"]
    into: text(64, 0) = ""       # merge only: the challenge that stays open
    note: text(600, 0) = ""
    statistic: Literal["mean", "median"] = "mean"
    min_pairs: int = Field(default=3, ge=1, le=20)
    metric: text(100, 0) = ""    # a reviewer can settle the measurement while publishing
    method: text(1200, 0) = ""
    direction: Literal["lower", "higher"] = "lower"


@router.post("/challenges/{cid}")
def decide_brief(cid: str, data: BriefDecision, conn: Db, user: Reviewer) -> Row:
    row = get_challenge(conn, cid, user)
    values: Row = {}
    if data.action == "publish":
        if row["status"] != "submitted":
            raise HTTPException(409, "Only submitted briefs can be published.")
        metric, method = data.metric or row["metric"], data.method or row["method"] or row["brief"]
        if not metric:
            raise HTTPException(422, "Define what will be measured before publishing.")
        values = dict(status="open", published=func.now(), metric=metric, method=method, help_wanted=False,
                      review_note="")
        if not active_protocol(conn, cid):
            conn.execute(protocols.insert().values(challenge=cid, version=1, direction=data.direction,
                                                   statistic=data.statistic, min_pairs=data.min_pairs,
                                                   constraints=(row["plan"] or {}).get("constraints", ""),
                                                   **protocol_defaults(metric, method)))
        message = f"Your brief “{row['title']}” is live."
    elif data.action == "request_changes":
        if row["status"] != "submitted" or not data.note:
            raise HTTPException(422, "Give the author a reason, and only on submitted briefs.")
        values, message = dict(status="draft", review_note=data.note), f"Changes requested on “{row['title']}”."
    elif data.action == "archive":
        values, message = dict(status="archived", review_note=data.note), f"“{row['title']}” was archived."
    elif data.action == "merge":
        if row["status"] in ("draft", "archived"):
            raise HTTPException(409, "Only submitted or published challenges can be merged.")
        if data.into == cid:
            raise HTTPException(422, "Choose a different challenge to merge into.")
        target = get_challenge(conn, data.into, public_only=True)
        move_followers(conn, cid, target["id"])
        values = dict(status="archived", merged_into=target["id"], review_note=data.note)
        message = f"“{row['title']}” was merged into “{target['title']}”."
    else:   # reopen after a material dispute
        if row["status"] not in ("replicated", "archived"):
            raise HTTPException(409, "Only replicated or archived challenges can be reopened.")
        values, message = (dict(status="testing", review_note=data.note, merged_into=None),
                           f"“{row['title']}” was reopened for testing.")
        if not active_protocol(conn, cid):   # it was never published, so it goes back to the queue, not the board
            values["status"], message = "submitted", f"“{row['title']}” is back in review."
        elif not row["published"]:   # it was taken down; reopening puts it back on the board
            values["published"] = func.now()
    conn.execute(challenges.update().where(challenges.c.id == cid).values(**values))
    log(conn, user, f"challenge.{data.action}", cid, f"into {data.into}. {data.note}" if data.action == "merge" else data.note)
    tell(conn, row["author"], f"brief:{cid}:{data.action}:{new_id()}", message,   # every decision is its own notice
         f"/submit?draft={cid}" if values["status"] == "draft" else f"/c/{values.get('merged_into') or cid}")
    return dict(id=cid, status=values["status"])


def move_followers(conn: Connection, source: str, target: str) -> None:
    """Followers hear about the surviving challenge. Votes stay behind: nobody voted for the other brief."""
    already = select(follows.c.user).where(follows.c.challenge == target)
    conn.execute(follows.insert().from_select(["challenge", "user", "muted"], select(
        literal(target), follows.c.user, follows.c.muted).where(follows.c.challenge == source, follows.c.user.not_in(already))))


class Decision(BaseModel):
    action: Literal["accept", "reject"]
    note: text(600, 0) = ""


class Sponsor(BaseModel):
    name: text(60, 0) = ""       # empty removes the sponsor
    url: text(200, 0) = ""


@router.put("/challenges/{cid}/sponsor")
def set_sponsor(cid: str, data: Sponsor, conn: Db, user: Admin) -> Row:
    """A sponsor is a disclosed label on the brief. It touches nothing that decides rankings or review."""
    get_challenge(conn, cid, user)
    if data.url and not data.url.startswith("https://"):
        raise HTTPException(422, "Sponsor links must start with https://")
    values = dict(sponsor=data.name, sponsor_url=data.url if data.name else "")
    conn.execute(challenges.update().where(challenges.c.id == cid).values(**values))
    log(conn, user, "sponsor", cid, data.name or "removed")
    return values


@router.post("/runs/{rid}")
def decide_run(rid: str, data: Decision, conn: Db, user: Reviewer) -> Row:
    run = conn.execute(select(runs).where(runs.c.id == rid)).mappings().first()
    if not run or run["state"] != "pending":
        raise HTTPException(404, "No pending run with that ID.")
    if run["performer"] == user["id"]:
        raise HTTPException(403, "You cannot verify your own run.")
    challenge = get_challenge(conn, run["challenge"], user)
    original = conn.execute(select(runs).where(runs.c.id == run["repeat_of"])).mappings().first()
    if original and original["performer"] == user["id"]:
        raise HTTPException(403, "You cannot verify a repeat of your own run.")
    state, status = "rejected", challenge["status"]
    if data.action == "accept":
        if original and original["state"] != "accepted":
            raise HTTPException(409, "The run this repeats is no longer accepted, so it cannot count as a repeat.")
        # A repeat that disagrees stays visible as a conflict instead of being buried.
        state = "conflict" if run["repeat_of"] and run["agrees"] is False else "accepted"
        conn.execute(assets.update().where(assets.c.run == rid).values(state="approved"))
        if status == "archived":
            pass   # a decision on a leftover run never brings an archived challenge back
        elif state == "accepted" and run["repeat_of"]:
            status = "replicated"
        elif status == "open":
            status = "testing"
    else:
        if not data.note:
            raise HTTPException(422, "Tell the maker why the run was not accepted.")
        conn.execute(assets.update().where(assets.c.run == rid).values(state="rejected"))
    conn.execute(runs.update().where(runs.c.id == rid).values(state=state, review_note=data.note))
    if status != challenge["status"]:
        conn.execute(challenges.update().where(challenges.c.id == challenge["id"]).values(status=status))
    log(conn, user, f"run.{state}", rid, data.note)
    link = f"/c/{challenge['id']}/results?run={rid}"
    tell(conn, run["performer"], f"run:{rid}:{state}", f"Your run on “{challenge['title']}” was {state}.", link)
    author = (challenge["author"],) if challenge["author"] else ()
    if status == "replicated" and status != challenge["status"]:
        notify(conn, challenge["id"], f"replicated:{rid}", f"“{challenge['title']}” has been independently repeated.",
               link, skip=run["performer"], also=author + (original["performer"],))
    elif state != "rejected":
        news = "a repeat that disagrees" if state == "conflict" else "a repeat" if original else "a new result"
        notify(conn, challenge["id"], f"run:{rid}", f"“{challenge['title']}” has {news}.", link,
               skip=run["performer"], also=(original["performer"],) if original else ())
    return dict(id=rid, state=state, challenge_status=status)


def restate(conn: Connection, cid: str) -> None:
    """Derive open / testing / replicated from the runs that are still standing."""
    current = conn.scalar(select(challenges.c.status).where(challenges.c.id == cid))
    if current not in ("open", "testing", "replicated"):
        return
    standing = conn.execute(select(runs.c.repeat_of).where(runs.c.challenge == cid, runs.c.state == "accepted")).all()
    status = "replicated" if any(r.repeat_of for r in standing) else "testing" if standing else "open"
    if status != current:
        conn.execute(challenges.update().where(challenges.c.id == cid).values(status=status))


class ReportDecision(BaseModel):
    action: Literal["uphold", "dismiss"]
    note: text(600, 3)


@router.post("/reports/{report_id}")
def decide_report(report_id: str, data: ReportDecision, conn: Db, user: Reviewer) -> Row:
    report = conn.execute(select(reports).where(reports.c.id == report_id)).mappings().first()
    if not report or report["state"] != "open":
        raise HTTPException(404, "No open report with that ID.")
    owner = None
    if data.action == "uphold":
        kind, target = report["kind"], report["target"]
        found = reported(conn, report)
        owner = found["owner"] if found and found["up"] else None   # already down: the earlier decision is the one to appeal
        if kind == "comment":
            conn.execute(comments.update().where(comments.c.id == target).values(state="hidden", pinned=False))
        elif kind == "run":
            # Repeats of a withdrawn run fall with it, then the challenge status is worked out again.
            gone = [target, *conn.scalars(select(runs.c.id).where(runs.c.repeat_of == target))]
            conn.execute(runs.update().where(runs.c.id.in_(gone)).values(state="rejected", review_note=data.note))
            conn.execute(assets.update().where(assets.c.run.in_(gone)).values(state="rejected"))
            restate(conn, conn.scalar(select(runs.c.challenge).where(runs.c.id == target)))
        else:   # a takedown: archived and unpublished, so only the author and reviewers can still open it
            conn.execute(challenges.update().where(challenges.c.id == target)
                         .values(status="archived", published=None, review_note=data.note))
    state = "upheld" if data.action == "uphold" else "dismissed"
    conn.execute(reports.update().where(reports.c.id == report_id)
                 .values(state=state, resolver=user["id"], resolution=data.note, owner=owner))
    tell(conn, owner, f"removed:{report_id}", f"Your {report['kind']} was taken down: {data.note} You can appeal.", "/me#removals")
    log(conn, user, f"report.{state}", f"{report['kind']}:{report['target']}", data.note)
    tell(conn, report["reporter"], f"report:{report_id}", f"Your report was reviewed: {state}.", "/me")
    return dict(id=report_id, state=state)


class AppealDecision(BaseModel):
    action: Literal["restore", "keep"]
    note: text(600, 3)


@router.post("/appeals/{report_id}")
def decide_appeal(report_id: str, data: AppealDecision, conn: Db, user: Admin) -> Row:
    report = conn.execute(select(reports).where(reports.c.id == report_id, reports.c.state == "appealed")).mappings().first()
    if not report:
        raise HTTPException(404, "No open appeal with that ID.")
    if report["owner"] == user["id"]:
        raise HTTPException(403, "Someone else has to decide an appeal about your own work.")
    if data.action == "restore":
        put_back(conn, report)
    state = "overturned" if data.action == "restore" else "final"
    conn.execute(reports.update().where(reports.c.id == report_id).values(state=state, answer=data.note))
    log(conn, user, f"appeal.{state}", report_id, data.note)
    verdict = "accepted" if data.action == "restore" else "turned down"
    tell(conn, report["owner"], f"appeal:{report_id}", f"Your appeal was {verdict}: {data.note}", "/me#removals")
    return dict(id=report_id, state=state)


def put_back(conn: Connection, report: Row) -> None:
    """Undo what upholding the report did, unless someone has changed the item since."""
    kind, target = report["kind"], report["target"]
    if kind == "comment":
        conn.execute(comments.update().where(comments.c.id == target, comments.c.state == "hidden").values(state="visible"))
    elif kind == "run":   # its evidence is checked again, along with the repeats that fell with it
        back = list(conn.scalars(select(runs.c.id).where(
            or_(runs.c.id == target, runs.c.repeat_of == target), runs.c.state == "rejected",
            runs.c.review_note == report["resolution"])))
        conn.execute(runs.update().where(runs.c.id.in_(back)).values(state="pending", review_note=""))
        conn.execute(assets.update().where(assets.c.run.in_(back)).values(state="pending"))
    else:
        ready = bool(active_protocol(conn, target))   # a brief that never had a test method goes back to review
        conn.execute(challenges.update().where(challenges.c.id == target, challenges.c.status == "archived",
                                               challenges.c.published.is_(None))
                     .values(status="open" if ready else "submitted", published=func.now() if ready else None, review_note=""))
        restate(conn, target)


@router.post("/comments/{comment_id}/restore")
def restore(comment_id: str, conn: Db, user: Reviewer) -> Row:
    """The appeal path: a hidden comment can be put back with its replies intact."""
    conn.execute(comments.update().where(comments.c.id == comment_id, comments.c.state == "hidden")
                 .values(state="visible"))
    conn.execute(reports.update().where(reports.c.kind == "comment", reports.c.target == comment_id,
                                        reports.c.owner.is_not(None), reports.c.state != "overturned")
                 .values(state="overturned", answer="A reviewer looked again and put it back."))
    log(conn, user, "comment.restore", comment_id)
    return dict(id=comment_id, state="visible")


@router.get("/audit")
def history(conn: Db, user: Reviewer) -> list[Row]:
    rows = conn.execute(select(audit, users.c.handle).join(users, users.c.id == audit.c.actor)
                        .order_by(audit.c.id.desc()).limit(100))
    return [dict(r) for r in rows.mappings()]


@router.get("/users")
def people(conn: Db, user: Admin, q: str = "") -> list[Row]:
    query = select(users.c.id, users.c.handle, users.c.email, users.c.role, users.c.status, users.c.created)
    if q:
        query = query.where(func.lower(users.c.handle).like(f"%{q.lower()}%"))
    return [dict(r) for r in conn.execute(query.order_by(users.c.created.desc()).limit(100)).mappings()]


class Access(BaseModel):
    role: Literal["member", "reviewer", "admin"] | None = None
    status: Literal["active", "suspended"] | None = None


@router.patch("/users/{user_id}")
def set_access(user_id: str, data: Access, conn: Db, user: Admin) -> Row:
    if user_id == user["id"]:
        raise HTTPException(403, "Ask another admin to change your own access.")
    values = data.model_dump(exclude_none=True)
    if not values or not conn.execute(users.update().where(users.c.id == user_id).values(**values)).rowcount:
        raise HTTPException(404, "Nothing to change.")
    if values.get("status") == "suspended":   # sign them out everywhere, so reinstating does not revive old sessions
        conn.execute(sessions.delete().where(sessions.c.user == user_id))
    log(conn, user, "user.access", user_id, str(values))
    return dict(id=user_id, **values)
