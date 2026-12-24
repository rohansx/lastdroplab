"""Threads, helpful reactions and reports. Comment reactions are separate from challenge votes."""
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import Connection, func, select

from .db import challenges, comments, insert_ignore, reactions, reports, runs, users
from .deps import Db, Contributor, Member, Reviewer, Row, Viewer, get_challenge, limit, log, notify, text

router = APIRouter(prefix="/api/v1", tags=["discussion"])


class NewComment(BaseModel):
    body: text(2000)
    parent_id: str | None = None
    run_id: str | None = None


class Body(BaseModel):
    body: text(2000)


@router.get("/challenges/{cid}/comments")
def thread(cid: str, conn: Db, user: Viewer) -> list[Row]:
    get_challenge(conn, cid, user)
    helpful = (select(func.count()).select_from(reactions).where(reactions.c.comment == comments.c.id)
               .scalar_subquery().label("helpful"))
    # ponytail: whole thread in one response, capped at 500; paginate when a thread outgrows that.
    rows = conn.execute(select(comments, users.c.handle, users.c.role, helpful)
                        .join(users, users.c.id == comments.c.author).where(comments.c.challenge == cid)
                        .order_by(comments.c.pinned.desc(), comments.c.created.desc()).limit(500)).mappings().all()
    reacted = set(conn.scalars(select(reactions.c.comment).where(reactions.c.user == user["id"]))) if user else set()
    parents = {r["parent"] for r in rows if r["parent"] and r["state"] == "visible"}
    out = []
    for r in rows:
        gone = r["state"] != "visible"
        if gone and (r["id"] not in parents or (r["state"] == "hidden" and r["parent"])):
            continue   # hidden and deleted comments vanish unless they hold replies together
        out.append(dict(id=r["id"], parent=r["parent"], run=r["run"], created=r["created"], pinned=r["pinned"],
                        edited=r["edited"], state=r["state"], helpful=r["helpful"], reacted=r["id"] in reacted,
                        body="" if gone else r["body"], author="" if gone else r["handle"],
                        author_role=r["role"], mine=bool(user) and user["id"] == r["author"] and not gone))
    return out


@router.post("/challenges/{cid}/comments", status_code=201)
def post(cid: str, data: NewComment, conn: Db, user: Contributor) -> Row:
    limit(user, "comment", 5, 60)
    challenge = get_challenge(conn, cid, user, public_only=True)
    also: tuple[str, ...] = ()
    if data.parent_id:
        parent = conn.execute(select(comments).where(comments.c.id == data.parent_id)).mappings().first()
        if not parent or parent["challenge"] != cid or parent["state"] != "visible":
            raise HTTPException(422, "That comment is no longer available.")
        if parent["parent"]:
            raise HTTPException(422, "Replies go one level deep.")
        also = (parent["author"],)
    if data.run_id and conn.scalar(select(runs.c.challenge).where(runs.c.id == data.run_id)) != cid:
        raise HTTPException(422, "That run belongs to a different challenge.")
    new = conn.execute(comments.insert().values(challenge=cid, author=user["id"], parent=data.parent_id,
                                                run=data.run_id, body=data.body)).inserted_primary_key[0]
    notify(conn, cid, f"comment:{new}", f"@{user['handle']} commented on {challenge['title']}",
           f"/c/{cid}/discuss?comment={new}", skip=user["id"], also=also)
    return dict(id=new)


def find(conn: Connection, comment_id: str) -> Row:
    row = conn.execute(select(comments).where(comments.c.id == comment_id)).mappings().first()
    if not row or row["state"] == "deleted":
        raise HTTPException(404, "Comment not found.")
    return dict(row)


@router.patch("/comments/{comment_id}")
def edit(comment_id: str, data: Body, conn: Db, user: Contributor) -> Row:
    row = find(conn, comment_id)
    if row["author"] != user["id"]:
        raise HTTPException(403, "You can only edit your own comments.")
    if row["state"] == "hidden":
        raise HTTPException(403, "A reviewer hid this comment, so it can no longer be changed.")
    conn.execute(comments.update().where(comments.c.id == comment_id).values(body=data.body, edited=True))
    return dict(id=comment_id, edited=True)


@router.delete("/comments/{comment_id}", status_code=204)
def remove(comment_id: str, conn: Db, user: Contributor) -> None:
    row = find(conn, comment_id)
    if row["author"] != user["id"]:
        raise HTTPException(403, "You can only delete your own comments.")
    if row["state"] == "hidden":   # the text is the moderation record and may be restored on appeal
        raise HTTPException(403, "A reviewer hid this comment, so it can no longer be changed.")
    # Keep the row as a tombstone so replies stay attached; drop the text.
    conn.execute(comments.update().where(comments.c.id == comment_id).values(state="deleted", body="", pinned=False))


@router.put("/comments/{comment_id}/helpful")
@router.delete("/comments/{comment_id}/helpful")
def helpful(comment_id: str, request: Request, conn: Db, user: Contributor) -> Row:
    row = find(conn, comment_id)
    if row["author"] == user["id"]:
        raise HTTPException(403, "You cannot mark your own comment as helpful.")
    limit(user, "vote", 30, 60)
    on = request.method == "PUT"
    if on:
        insert_ignore(conn, reactions, comment=comment_id, user=user["id"])
    else:
        conn.execute(reactions.delete().where(reactions.c.comment == comment_id, reactions.c.user == user["id"]))
    count = conn.scalar(select(func.count()).select_from(reactions).where(reactions.c.comment == comment_id))
    return dict(reacted=on, helpful=count)


@router.put("/comments/{comment_id}/pin")
@router.delete("/comments/{comment_id}/pin")
def pin(comment_id: str, request: Request, conn: Db, user: Reviewer) -> Row:
    """One pinned method clarification per challenge. Pinning never edits the protocol itself."""
    row = find(conn, comment_id)
    on = request.method == "PUT"
    conn.execute(comments.update().where(comments.c.challenge == row["challenge"]).values(pinned=False))
    conn.execute(comments.update().where(comments.c.id == comment_id).values(pinned=on))
    log(conn, user, "comment.pin" if on else "comment.unpin", comment_id)
    return dict(pinned=on)


def reported(conn: Connection, report: Row) -> Row:
    """What a report is about, in one shape, whatever kind it is. Empty when it no longer exists."""
    table = {"comment": comments, "run": runs, "challenge": challenges}[report["kind"]]
    row = conn.execute(select(table).where(table.c.id == report["target"])).mappings().first()
    if not row:
        return {}
    return dict(owner=row.get("author") or row.get("performer"), challenge=row.get("challenge") or row["id"],
                excerpt=(row.get("body") or row.get("notes") or row.get("title") or "")[:240],
                up=row["status"] != "archived" if report["kind"] == "challenge" else row["state"] not in ("hidden", "rejected"))


class Report(BaseModel):
    kind: Literal["comment", "run", "challenge"]
    target: text(40)
    reason: text(500, 3)


@router.post("/reports", status_code=201)
def report(data: Report, conn: Db, user: Contributor) -> Row:
    limit(user, "report", 10, 3600)
    if not reported(conn, data.model_dump()):
        raise HTTPException(404, "Nothing to report there.")
    rid = conn.execute(reports.insert().values(reporter=user["id"], **data.model_dump())).inserted_primary_key[0]
    return dict(receipt=rid)


@router.get("/me/removals")
def removals(conn: Db, user: Member) -> list[Row]:
    """Work of mine that a report took down, with the reason. It never says who reported it."""
    rows = conn.execute(select(reports).where(reports.c.owner == user["id"]).order_by(reports.c.created.desc()).limit(20))
    return [dict({k: r[k] for k in ("id", "kind", "state", "resolution", "appeal", "answer", "created")},
                 excerpt=reported(conn, r).get("excerpt", "")) for r in rows.mappings()]


class Appeal(BaseModel):
    reason: text(600, 10)


@router.post("/me/removals/{report_id}/appeal")
def appeal(report_id: str, data: Appeal, conn: Db, user: Member) -> Row:
    """One appeal for each decision."""
    done = conn.execute(reports.update().where(reports.c.id == report_id, reports.c.owner == user["id"],
                                               reports.c.state == "upheld").values(state="appealed", appeal=data.reason))
    if not done.rowcount:
        raise HTTPException(409, "This decision cannot be appealed again.")
    log(conn, user, "appeal.open", report_id)
    return dict(id=report_id, state="appealed")
