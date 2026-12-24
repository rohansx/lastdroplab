"""Turn a question into a draft plan that a person then edits. Nothing is saved, run or published here.

The built-in planner matches words to the reviewed starting points in catalog/starters.json and is free. A hosted site
can name an AI planner in LDL_PLANNER; its answer has to pass the same checks, and anything else falls back to the
built-in one.
"""
import json
import logging
import os
import re
from functools import cache
from importlib import import_module
from pathlib import Path
from threading import BoundedSemaphore
from typing import Any, Literal, Protocol

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select, text as sql

from . import db, templates
from .challenges import Category, Plan, active_protocol, similar
from .compute import dollars
from .db import planner_calls
from .deps import Contributor, Db, Row, limit, now, text

logger = logging.getLogger("lab.planner")
router = APIRouter(prefix="/api/v1", tags=["planner"])

MONTHLY_BUDGET = dollars("LDL_PLANNER_MONTHLY_USD")   # zero keeps the AI planner off
AI_SLOTS = BoundedSemaphore(4)   # a request keeps its database connection while the AI thinks, so only a few may wait
STARTERS = {s["key"]: s for s in json.loads(
    (Path(__file__).resolve().parents[3] / "catalog" / "starters.json").read_text(encoding="utf8"))}
PREDICTS = re.compile(r"\b(predict|simulat\w*|calculat\w*|estimat\w*|how far (will|would|can|does))\b", re.I)
UNSAFE = re.compile(r"(?i:https?:)|\w\.[a-z]{2,}|[<>`{}]|\$\(")       # a plan is plain sentences: no links, markup or code


class Proposal(BaseModel):
    """What a planner may return. It picks a reviewed starting point and words the test; it cannot add anything else."""
    model_config = ConfigDict(extra="forbid")
    starter: Literal["distance", "spill", "time", "other"]
    title: text(100, 3)
    category: Category
    metric: text(100, 0)
    method: text(1200, 0)
    plan: Plan
    assumptions: list[text(200)] = Field(max_length=6)


class Answer(BaseModel):
    data: dict[str, Any]
    cost: int = Field(ge=0)     # nanodollars, measured
    model: str


class AiPlanner(Protocol):
    cap: int                    # the most one call can cost, in nanodollars
    def propose(self, question: str, starters: list[Row], problem: str) -> Answer: ...   # problem: why the last try failed


@cache
def ai() -> AiPlanner | None:
    name = os.getenv("LDL_PLANNER")
    if not name:
        return None
    module, _, attribute = name.partition(":")
    return getattr(import_module(module), attribute)()


def enabled() -> bool:
    return bool(MONTHLY_BUDGET and ai())


def check(data: Row) -> Proposal:
    """Raise ValueError with a reason a planner can act on."""
    try:
        proposal = Proposal.model_validate(data)
    except ValidationError as problem:
        raise ValueError("; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in problem.errors()[:5]))
    words = [proposal.title, proposal.metric, proposal.method, *proposal.plan.model_dump().values(), *proposal.assumptions]
    if any(UNSAFE.search(w) for w in words):
        raise ValueError("Use plain sentences only: no links, markup or code.")
    return proposal


def built_in(question: str) -> Proposal:
    asked = set(re.findall(r"[a-z]+", question.lower()))
    best = max(STARTERS.values(), key=lambda s: len(asked & set(s["words"])))
    title = question.strip().rstrip("?.! ")[:100]
    title = title if len(title) >= 3 else "My question"
    category = next((c for c in db.CATEGORIES if c.lower() in asked), "Other")
    if not asked & set(best["words"]):
        return Proposal(starter="other", title=title, category=category, metric="", method="", plan=Plan(), assumptions=[
            "I could not tell what to measure. Say what should get longer, smaller, faster or drier, or ask a reviewer."])
    return Proposal(starter=best["key"], title=title, category=category, metric=best["metric"], method=best["method"],
                    plan=Plan(**best["plan"]), assumptions=[
                        f"I read this as “{best['label']}” Pick another starting point if that is wrong.",
                        "The numbers of trials and the things kept fixed are suggestions. Change what does not fit."])


def reserve(user_id: str, amount: int) -> str | None:
    """Hold the most a call can cost, in its own short transaction, or return None when the month is spent."""
    month = now().strftime("%Y-%m")
    with db.side_engine.begin() as conn:
        if conn.dialect.name == "postgresql":
            conn.execute(sql("select pg_advisory_xact_lock(7069)"))
        else:
            conn.execute(planner_calls.update().where(planner_calls.c.id == "").values(model=""))
        held = conn.scalar(select(func.coalesce(func.sum(func.coalesce(planner_calls.c.cost, planner_calls.c.cap)), 0))
                           .where(planner_calls.c.month == month))
        if int(held) + amount > MONTHLY_BUDGET:
            return None
        return conn.execute(planner_calls.insert().values(user=user_id, month=month, cap=amount)).inserted_primary_key[0]


def ask_ai(question: str, user_id: str) -> tuple[Proposal, str] | None:
    """None means use the built-in planner."""
    if not AI_SLOTS.acquire(blocking=False):
        return None
    try:
        return try_twice(question, user_id)
    finally:
        AI_SLOTS.release()


def try_twice(question: str, user_id: str) -> tuple[Proposal, str] | None:
    """One try and one correction."""
    problem = ""
    for _ in range(2):
        call = reserve(user_id, ai().cap)
        if not call:
            logger.warning("The AI planner has used its budget for this month")
            return None
        try:   # the question is only words to plan from; whatever it says, the answer must pass check()
            answer = Answer.model_validate(ai().propose(question, list(STARTERS.values()), problem))
        except Exception:   # we cannot know what a failed call cost, so its cap stays held
            logger.exception("The AI planner failed")
            return None
        with db.side_engine.begin() as conn:
            conn.execute(planner_calls.update().where(planner_calls.c.id == call).values(cost=answer.cost, model=answer.model))
        try:
            return check(answer.data), answer.model
        except ValueError as reason:
            problem = str(reason)
    return None


class Question(BaseModel):
    question: text(400, 8)


@router.get("/starters")
def starters() -> Row:
    return dict(ai=enabled(), items=[{k: s[k] for k in ("key", "label", "metric", "method", "plan", "scene")}
                                     for s in STARTERS.values()])


@router.post("/proposals")
def propose(data: Question, conn: Db, user: Contributor) -> Row:
    limit(user, "proposal", 20, 86400)
    result = ask_ai(data.question, user["id"]) if enabled() else None
    proposal, source = result or (built_in(data.question), "built-in")
    close = similar(conn, data.question)
    for c in close:
        protocol = active_protocol(conn, c["id"])
        c["has_model"] = bool(protocol) and protocol["template"] in templates.TEMPLATES
    note = ""
    if PREDICTS.search(data.question) and not any(c["has_model"] for c in close):   # decided here, never by a model
        note = "The lab has no tested model for this, so it cannot predict the answer."
        if proposal.method:
            note += " Here is a way to measure it."
    scene = STARTERS[proposal.starter]["scene"] if proposal.starter in STARTERS else None
    return dict(proposal.model_dump(), scene=scene, note=note, similar=close, source=source)
