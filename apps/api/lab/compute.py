"""Quotes, quota and reservations for model runs that need a server. Off unless a budget is configured.

Nothing here talks to a provider; `lab.worker` does. A member sees the most a run can cost before starting it,
and why one was refused.
"""
import os
from datetime import timedelta
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Connection, func, select, text as sql

from . import templates
from .challenges import active_protocol
from .db import jobs, quotes
from .deps import Contributor, Db, Member, Row, get_challenge, limit, now, text

router = APIRouter(prefix="/api/v1", tags=["compute"])

USD = 1_000_000_000
RATES, PER_VCPU, PER_GIB = "cpu-2026-12", 14_000, 4_500            # nanodollars a second
MODES = {"quick": (2, 2, 120), "standard": (4, 4, 600)}           # vCPU, GiB, longest run in seconds
RUNS_A_DAY, ALLOWANCE = 5, USD // 4                               # fair use, for each member and UTC day
ACTIVE_EACH, ACTIVE_ALL = 2, 8
QUOTE_LIFE = timedelta(minutes=5)
ACTIVE = ("queued", "running", "uncertain")


def dollars(name: str) -> int:
    return int(Decimal(os.getenv(name) or "0") * USD)


# Project ceilings, in dollars. Both default to zero, which keeps server runs off.
DAILY_BUDGET, TOTAL_BUDGET = dollars("LDL_COMPUTE_DAILY_USD"), dollars("LDL_COMPUTE_TOTAL_USD")


def cost(mode: str, seconds: float) -> int:
    cpu, ram, _ = MODES[mode]
    return int(-(-(PER_VCPU * cpu + PER_GIB * ram) * Decimal(str(seconds)) // 1))   # rounded up


def cap(mode: str) -> int:
    return cost(mode, MODES[mode][2])


def midnight() -> int:
    t = now()
    return int(((t + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0) - t).total_seconds()) + 1


def usage(conn: Connection, user_id: str) -> Row:
    held = func.coalesce(func.sum(func.coalesce(jobs.c.settled, jobs.c.cap)), 0)   # an unsettled job holds its full cap
    today = jobs.c.day == now().date().isoformat()
    mine = jobs.c.user == user_id
    used, spent = conn.execute(select(func.count(), held).where(mine, today, jobs.c.counts)).one()
    count = lambda *where: conn.scalar(select(func.count()).select_from(jobs).where(jobs.c.state.in_(ACTIVE), *where))
    return dict(used=used, spent=int(spent), active=count(mine), active_all=count(),
                today=int(conn.scalar(select(held).where(today))), total=int(conn.scalar(select(held))))


def refuse(use: Row, amount: int) -> None:
    """Raise with the reason when a run of this size cannot start now."""
    if not (DAILY_BUDGET and TOTAL_BUDGET):
        raise HTTPException(503, "Server runs are switched off. You can still record a physical test.")
    wait = {"Retry-After": str(midnight())}
    if use["used"] >= RUNS_A_DAY:
        raise HTTPException(429, f"You have used your {RUNS_A_DAY} server runs for today. They reset at midnight UTC.", wait)
    if use["spent"] + amount > ALLOWANCE:
        raise HTTPException(429, "This run is larger than what is left of your daily allowance.", wait)
    if use["active"] >= ACTIVE_EACH:
        raise HTTPException(429, "Wait for one of your runs to finish first.", {"Retry-After": "60"})
    if use["active_all"] >= ACTIVE_ALL:
        raise HTTPException(503, "Every server slot is busy. Try again in a few minutes.", {"Retry-After": "120"})
    if use["today"] + amount > DAILY_BUDGET or use["total"] + amount > TOTAL_BUDGET:
        raise HTTPException(503, "The lab has reached its compute budget for now. Your design is safe; try a physical test.")


def one_at_a_time(conn: Connection) -> None:
    """Hold until commit, so two requests can never both take the last slot."""
    if conn.dialect.name == "postgresql":
        conn.execute(sql("select pg_advisory_xact_lock(7068)"))
    else:   # SQLite: any write statement takes the single write lock, even one that matches nothing
        conn.execute(jobs.update().where(jobs.c.id == "").values(error=""))


class QuoteRequest(BaseModel):
    params: dict[text(40), Any] = Field(max_length=8)
    mode: Literal["quick", "standard"]
    fresh: bool = False   # run it again even if the same answer is on file


@router.post("/challenges/{cid}/quotes", status_code=201)
def quote(cid: str, data: QuoteRequest, conn: Db, user: Contributor) -> Row:
    get_challenge(conn, cid, user, public_only=True)
    limit(user, "quote", 30, 3600)
    protocol = active_protocol(conn, cid)
    template = templates.TEMPLATES.get(protocol["template"]) if protocol else None
    if not template or data.mode not in template.get("modes", ()):
        raise HTTPException(409, "This challenge has no model that runs this way. Record a physical test instead.")
    try:
        templates.check(protocol["template"], data.params)
    except templates.Invalid as problem:
        raise HTTPException(422, str(problem))
    if not data.fresh:
        done = conn.execute(select(jobs.c.run, jobs.c.params).where(
            jobs.c.protocol == protocol["id"], jobs.c.mode == data.mode, jobs.c.state == "done")
            .order_by(jobs.c.created))
        for run, params in done:   # finished model runs are public, so anyone may reuse one; it is never a repeat
            if params == data.params:
                return dict(id=None, cached_run=run, cap=0)
    amount, use = cap(data.mode), usage(conn, user["id"])
    refuse(use, amount)
    expires = now() + QUOTE_LIFE
    qid = conn.execute(quotes.insert().values(
        user=user["id"], challenge=cid, protocol=protocol["id"], mode=data.mode, params=data.params,
        rates=RATES, cap=amount, expires=expires)).inserted_primary_key[0]
    cpu, ram, seconds = MODES[data.mode]
    return dict(id=qid, cached_run=None, cap=amount, expires=expires, rates=RATES, vcpu=cpu, gib=ram,
                max_seconds=seconds, runs_left=RUNS_A_DAY - use["used"])


def shape(job: Row) -> Row:
    return {k: job[k] for k in ("id", "challenge", "state", "mode", "params", "cap", "settled", "cancel", "run", "error")}


@router.post("/quotes/{qid}/start", status_code=201)
def start(qid: str, conn: Db, user: Contributor) -> Row:
    q = conn.execute(select(quotes).where(quotes.c.id == qid, quotes.c.user == user["id"])).mappings().first()
    if not q:
        raise HTTPException(404, "That quote does not exist.")
    get_challenge(conn, q["challenge"], user, public_only=True)
    one_at_a_time(conn)
    earlier = conn.execute(select(jobs).where(jobs.c.quote == qid)).mappings().first()
    if earlier:   # a retry after a lost response
        return shape(earlier)
    fresh = conn.scalar(select(quotes.c.id).where(quotes.c.id == qid, quotes.c.expires > now()))
    if not fresh or q["rates"] != RATES or active_protocol(conn, q["challenge"])["id"] != q["protocol"]:
        raise HTTPException(409, "That quote is out of date. Ask for a new one.")
    refuse(usage(conn, user["id"]), q["cap"])
    jid = conn.execute(jobs.insert().values(
        quote=qid, day=now().date().isoformat(),
        **{k: q[k] for k in ("user", "challenge", "protocol", "mode", "params", "cap")})).inserted_primary_key[0]
    return shape(conn.execute(select(jobs).where(jobs.c.id == jid)).mappings().one())


def own_job(conn: Connection, jid: str, user: Row) -> Row:
    job = conn.execute(select(jobs).where(jobs.c.id == jid, jobs.c.user == user["id"])).mappings().first()
    if not job:
        raise HTTPException(404, "That run does not exist.")
    return shape(job)


@router.get("/jobs/{jid}")
def status(jid: str, conn: Db, user: Member) -> Row:
    return own_job(conn, jid, user)


@router.post("/jobs/{jid}/cancel")
def cancel(jid: str, conn: Db, user: Member) -> Row:
    own_job(conn, jid, user)
    # Not started yet: nothing was spent, so the slot comes back. Otherwise the worker stops it and settles the cost.
    conn.execute(jobs.update().where(jobs.c.id == jid, jobs.c.state == "queued")
                 .values(state="cancelled", settled=0, counts=False, cancel=True))
    conn.execute(jobs.update().where(jobs.c.id == jid, jobs.c.state.in_(ACTIVE)).values(cancel=True))
    return own_job(conn, jid, user)
