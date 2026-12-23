"""Protocols, designs, measured runs and evidence files. Scores are always computed here, never in the browser."""
import io
import os
from hashlib import sha256
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy import Connection, func, select

from . import scoring
from .challenges import active_protocol
from .db import assets, designs, new_id, protocols, revisions, runs, users
from .deps import Db, Member, Reviewer, Row, Viewer, get_challenge, is_reviewer, limit, log, notify, text

router = APIRouter(prefix="/api/v1", tags=["experiments"])
STORE = Path(os.getenv("LDL_ASSET_DIR", Path(__file__).resolve().parents[1] / "var" / "assets"))
LIMITS = {"image/jpeg": 8, "image/png": 8, "model/gltf-binary": 5, "video/mp4": 50}   # MB, pilot limits
PUBLIC_RUNS = ("accepted", "conflict")


# ---- protocols -------------------------------------------------------------------------------------------------

class Protocol(BaseModel):
    metric: text(100)
    unit: text(20, 0) = ""
    direction: Literal["lower", "higher"] = "lower"
    scale: Literal["ratio", "interval"] = "ratio"
    method: text(1200)
    constraints: text(600, 0) = ""
    min_pairs: int = Field(3, ge=1, le=20)
    tolerance: float | None = Field(None, ge=0, allow_inf_nan=False)
    evidence_required: bool = True


@router.get("/challenges/{cid}/protocols")
def versions(cid: str, conn: Db, user: Viewer) -> list[Row]:
    get_challenge(conn, cid, user)
    rows = conn.execute(select(protocols).where(protocols.c.challenge == cid).order_by(protocols.c.version.desc()))
    return [dict(r) for r in rows.mappings()]


@router.post("/challenges/{cid}/protocols", status_code=201)
def revise_protocol(cid: str, data: Protocol, conn: Db, user: Reviewer) -> Row:
    """Changing the method, unit or constraints always makes a new version; old results keep their own ranking."""
    challenge = get_challenge(conn, cid, user)
    current = active_protocol(conn, cid)
    version = (current["version"] if current else 0) + 1
    pid = conn.execute(protocols.insert().values(challenge=cid, version=version, **data.model_dump())
                       ).inserted_primary_key[0]
    log(conn, user, "protocol.revise", cid, f"v{version}")
    notify(conn, cid, f"protocol:{pid}", f"{challenge['title']} has a new test method (v{version})",
           f"/c/{cid}/test", skip=user["id"])
    return dict(id=pid, version=version)


# ---- designs ---------------------------------------------------------------------------------------------------

Params = dict[str, float | int | str | bool]


class Revision(BaseModel):
    params: Params = Field(default_factory=dict, max_length=20)
    notes: text(600, 0) = ""


class Design(Revision):
    title: text(80, 3)
    description: text(1200, 0) = ""
    approach: Literal["human", "ai", "nature"] = "human"
    credits: text(200, 0) = ""
    parent_id: str | None = None


@router.get("/challenges/{cid}/designs")
def list_designs(cid: str, conn: Db, user: Viewer) -> list[Row]:
    get_challenge(conn, cid, user)
    revs: dict[str, list[Row]] = {}
    query = (select(revisions).join(designs, designs.c.id == revisions.c.design)
             .where(designs.c.challenge == cid).order_by(revisions.c.number.desc()))
    for r in conn.execute(query).mappings():
        revs.setdefault(r["design"], []).append(dict(r))
    rows = conn.execute(select(designs, users.c.handle.label("owner_handle")).join(users, users.c.id == designs.c.owner)
                        .where(designs.c.challenge == cid).order_by(designs.c.created.desc())).mappings()
    return [dict(d, revisions=revs.get(d["id"], []), mine=bool(user) and user["id"] == d["owner"]) for d in rows]


@router.post("/challenges/{cid}/designs", status_code=201)
def create_design(cid: str, data: Design, conn: Db, user: Member) -> Row:
    get_challenge(conn, cid, user, public_only=True)
    limit(user, "design", 10, 3600)
    if data.parent_id and conn.scalar(select(designs.c.challenge).where(designs.c.id == data.parent_id)) != cid:
        raise HTTPException(422, "The source design belongs to a different challenge.")
    did = conn.execute(designs.insert().values(
        challenge=cid, owner=user["id"], parent=data.parent_id,
        **data.model_dump(include={"title", "description", "approach", "credits"}))).inserted_primary_key[0]
    rid = conn.execute(revisions.insert().values(design=did, number=1, params=data.params, notes=data.notes)
                       ).inserted_primary_key[0]
    return dict(id=did, revision_id=rid)


@router.post("/designs/{did}/revisions", status_code=201)
def add_revision(did: str, data: Revision, conn: Db, user: Member) -> Row:
    """Revisions are immutable: a change is a new numbered revision, so old runs keep pointing at what was tested."""
    design = conn.execute(select(designs).where(designs.c.id == did)).mappings().first()
    if not design:
        raise HTTPException(404, "Design not found.")
    if design["owner"] != user["id"]:
        raise HTTPException(403, "Only the owner can revise this design.")
    number = conn.scalar(select(func.max(revisions.c.number)).where(revisions.c.design == did)) + 1
    rid = conn.execute(revisions.insert().values(design=did, number=number, **data.model_dump())).inserted_primary_key[0]
    return dict(id=rid, number=number)


# ---- evidence files --------------------------------------------------------------------------------------------

def sniff(head: bytes) -> str | None:
    """Trust the bytes, not the filename or the browser's content type."""
    if head[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if head[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if head[:4] == b"glTF":
        return "model/gltf-binary"
    if head[4:8] == b"ftyp":
        return "video/mp4"
    return None


def clean_image(data: bytes, mime: str) -> bytes:
    """Re-encode pixels only, which drops EXIF including GPS location."""
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except Exception:
        raise HTTPException(422, "That image could not be read.")
    out = io.BytesIO()
    if mime == "image/jpeg":
        image.convert("RGB").save(out, "JPEG", quality=88)
    else:
        image.save(out, "PNG")
    return out.getvalue()


@router.post("/assets", status_code=201)
async def upload(file: UploadFile, conn: Db, user: Member) -> Row:
    limit(user, "upload", 20, 3600)
    data = await file.read(51 * 2**20)
    mime = sniff(data[:16])
    if not mime:
        raise HTTPException(422, "Upload a JPEG, PNG, MP4 or self-contained GLB file.")
    if len(data) > LIMITS[mime] * 2**20:
        raise HTTPException(422, f"That file is over the {LIMITS[mime]} MB limit.")
    if mime == "model/gltf-binary" and b'"uri"' in data[:int.from_bytes(data[12:16], "little") + 20]:
        raise HTTPException(422, "Models must be self-contained, with no external references.")
    if mime.startswith("image/"):
        data = clean_image(data, mime)
    # ponytail: local disk, files quarantined until a reviewer approves; swap for private object storage in production.
    aid = new_id()
    STORE.mkdir(parents=True, exist_ok=True)
    (STORE / aid).write_bytes(data)
    conn.execute(assets.insert().values(id=aid, owner=user["id"], mime=mime, size=len(data),
                                        digest=sha256(data).hexdigest(), name=(file.filename or "")[:120]))
    return dict(id=aid, mime=mime, size=len(data))


@router.get("/assets/{aid}")
def download(aid: str, conn: Db, user: Viewer) -> FileResponse:
    row = conn.execute(select(assets, runs.c.state.label("run_state"))
                       .outerjoin(runs, runs.c.id == assets.c.run).where(assets.c.id == aid)).mappings().first()
    public = row and row["state"] == "approved" and row["run_state"] in PUBLIC_RUNS
    private = row and user and (user["id"] == row["owner"] or is_reviewer(user))
    if not (public or private) or not (STORE / aid).is_file():
        raise HTTPException(404, "File not found.")
    return FileResponse(STORE / aid, media_type=row["mime"],
                        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


# ---- runs ------------------------------------------------------------------------------------------------------

class NewRun(BaseModel):
    challenge_id: str
    revision_id: str | None = None
    pairs: list[list[Any]] = Field(min_length=1, max_length=20)
    notes: text(1200)
    kind: Literal["physical", "simulation", "illustration"] = "physical"
    evidence_ids: list[str] = Field(default_factory=list, max_length=6)
    repeat_of: str | None = None


def check_repeat(conn: Connection, data: NewRun, protocol: Row, user: Row) -> Row:
    original = conn.execute(select(runs).where(runs.c.id == data.repeat_of)).mappings().first()
    if not original or original["challenge"] != data.challenge_id or original["state"] != "accepted":
        raise HTTPException(422, "Only an accepted run on this challenge can be repeated.")
    if original["performer"] == user["id"]:
        raise HTTPException(403, "An independent repeat has to come from a different maker.")
    if original["protocol"] != protocol["id"]:
        raise HTTPException(409, "The test method changed since that run. Repeat against the current version.")
    if original["revision"] != data.revision_id:
        raise HTTPException(422, "Repeat the same design revision as the original run.")
    if not data.evidence_ids and protocol["evidence_required"]:
        raise HTTPException(422, "A repeat needs its own new evidence.")
    return dict(original)


@router.post("/runs", status_code=201)
def post_run(data: NewRun, conn: Db, user: Member) -> Row:
    limit(user, "run", 10, 3600)
    challenge = get_challenge(conn, data.challenge_id, user, public_only=True)
    protocol = active_protocol(conn, data.challenge_id)
    if data.revision_id:
        owner_challenge = conn.scalar(select(designs.c.challenge).join(revisions, revisions.c.design == designs.c.id)
                                      .where(revisions.c.id == data.revision_id))
        if owner_challenge != data.challenge_id:
            raise HTTPException(422, "That design belongs to a different challenge.")
    try:
        score = scoring.compare(data.pairs, protocol["direction"], protocol["scale"])
    except scoring.Invalid as problem:
        raise HTTPException(422, str(problem))
    original = check_repeat(conn, data, protocol, user) if data.repeat_of else None
    files = conn.execute(select(assets).where(assets.c.id.in_(data.evidence_ids))).mappings().all()
    if len(files) != len(set(data.evidence_ids)) or any(f["owner"] != user["id"] or f["run"] for f in files):
        raise HTTPException(422, "Evidence must be your own new uploads.")
    rid = conn.execute(runs.insert().values(
        challenge=data.challenge_id, protocol=protocol["id"], revision=data.revision_id, performer=user["id"],
        repeat_of=data.repeat_of, kind=data.kind, notes=data.notes, pairs=data.pairs,
        agrees=scoring.agrees(original["improvement"], score["improvement"], protocol["tolerance"]) if original else None,
        **{k: score[k] for k in ("baseline", "variant", "improvement", "percent")})).inserted_primary_key[0]
    if files:
        conn.execute(assets.update().where(assets.c.id.in_(data.evidence_ids)).values(run=rid))
    also = (original["performer"],) if original else ()
    notify(conn, data.challenge_id, f"run:{rid}",
           f"@{user['handle']} posted a {'repeat' if original else 'result'} on {challenge['title']}",
           f"/c/{data.challenge_id}/results?run={rid}", skip=user["id"], also=also)
    return dict(id=rid, state="pending", unit=protocol["unit"], **score)


def shape_runs(conn: Connection, user: Row | None, where: list) -> list[Row]:
    """Runs as the viewer may see them: public once reviewed, otherwise only to the performer and reviewers."""
    query = (select(runs, users.c.handle, protocols.c.version.label("protocol_version"), protocols.c.unit,
                    protocols.c.min_pairs, protocols.c.evidence_required, protocols.c.direction,
                    revisions.c.number.label("revision_number"), designs.c.title.label("design_title"),
                    designs.c.id.label("design_id"), designs.c.approach)
             .join(users, users.c.id == runs.c.performer).join(protocols, protocols.c.id == runs.c.protocol)
             .outerjoin(revisions, revisions.c.id == runs.c.revision)
             .outerjoin(designs, designs.c.id == revisions.c.design)
             .where(*where).order_by(runs.c.created.desc()))
    rows = [dict(r) for r in conn.execute(query).mappings()]
    files: dict[str, list[Row]] = {}
    for f in conn.execute(select(assets).where(assets.c.run.in_([r["id"] for r in rows]))).mappings():
        files.setdefault(f["run"], []).append(dict(f))
    out = []
    for r in rows:
        own = bool(user) and user["id"] == r["performer"]
        if r["state"] not in PUBLIC_RUNS and not (own or is_reviewer(user)):
            continue
        evidence = [dict(id=f["id"], mime=f["mime"], name=f["name"], state=f["state"]) for f in files.get(r["id"], [])
                    if f["state"] == "approved" or own or is_reviewer(user)]
        proven = not r["evidence_required"] or any(f["state"] == "approved" for f in files.get(r["id"], []))
        ranked = (r["state"] == "accepted" and r["kind"] != "illustration"
                  and len(r["pairs"]) >= r["min_pairs"] and proven)
        base, new = [p[0] for p in r["pairs"]], [p[1] for p in r["pairs"]]
        out.append(dict(r, performer=r["handle"], mine=own, evidence=evidence, ranked=ranked,
                        spread=[max(base) - min(base), max(new) - min(new)]))
    return out


@router.get("/challenges/{cid}/runs")
def list_runs(cid: str, conn: Db, user: Viewer) -> Row:
    """Runs plus rankings. A ranking never mixes protocol versions or evidence classes."""
    get_challenge(conn, cid, user)
    items = shape_runs(conn, user, [runs.c.challenge == cid])
    current = active_protocol(conn, cid)
    boards: dict[tuple[int, str], list[Row]] = {}
    for r in items:
        if r["ranked"]:
            boards.setdefault((r["protocol_version"], r["kind"]), []).append(r)
    rankings = []
    for (version, kind), group in sorted(boards.items(), key=lambda b: (-b[0][0], b[0][1])):
        best_first = sorted(group, key=lambda r: r["variant"], reverse=group[0]["direction"] == "higher")
        rankings.append(dict(protocol_version=version, kind=kind, current=bool(current) and version == current["version"],
                             run_ids=[r["id"] for r in best_first]))
    return dict(items=items, rankings=rankings)


@router.get("/runs/{rid}")
def get_run(rid: str, conn: Db, user: Viewer) -> Row:
    found = shape_runs(conn, user, [runs.c.id == rid])
    if not found:
        raise HTTPException(404, "Run not found.")   # same answer for missing and private, so nothing leaks
    return found[0]
