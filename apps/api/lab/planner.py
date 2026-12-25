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
from math import isfinite
from pathlib import Path
from random import Random
from statistics import fmean
from threading import BoundedSemaphore
from typing import Any, Callable, Literal, Protocol

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select, text as sql

from . import db, templates
from .challenges import Category, Plan, active_protocol, similar
from .compute import dollars
from .db import planner_calls
from .deps import Contributor, Db, Row, get_challenge, limit, now, text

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
    def tune(self, wish: str, model: Row, problem: str) -> Answer: ...                    # {"params": {...}, "why": "..."}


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


def ask_ai[T](user_id: str, ask: Callable[[str], Answer], accept: Callable[[Row], T]) -> tuple[T, str] | None:
    """What the AI answered and which model said it, or None when it cannot help. `ask` gets the last try's problem."""
    if not AI_SLOTS.acquire(blocking=False):
        return None
    try:
        return try_twice(user_id, ask, accept)
    finally:
        AI_SLOTS.release()


def try_twice[T](user_id: str, ask: Callable[[str], Answer], accept: Callable[[Row], T]) -> tuple[T, str] | None:
    """One try and one correction."""
    problem = ""
    for _ in range(2):
        call = reserve(user_id, ai().cap)
        if not call:
            logger.warning("The AI planner has used its budget for this month")
            return None
        try:   # the question is only words to plan from; whatever it says, the answer must pass accept()
            answer = Answer.model_validate(ask(problem))
        except Exception:   # we cannot know what a failed call cost, so its cap stays held
            logger.exception("The AI planner failed")
            return None
        with db.side_engine.begin() as conn:
            conn.execute(planner_calls.update().where(planner_calls.c.id == call).values(cost=answer.cost, model=answer.model))
        try:
            return accept(answer.data), answer.model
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
    result = ask_ai(user["id"], lambda problem: ai().propose(data.question, list(STARTERS.values()), problem),
                    check) if enabled() else None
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


class Tuning(BaseModel):
    model_config = ConfigDict(extra="forbid")
    params: dict[str, float]
    why: text(200, 3)


def settle(name: str, data: Row) -> Row:
    """An AI's settings, moved to the nearest ones the model allows. Raise ValueError if they are not settings at all."""
    try:
        tuning = Tuning.model_validate(data)
    except ValidationError as problem:
        raise ValueError("; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in problem.errors()[:5]))
    if UNSAFE.search(tuning.why):
        raise ValueError("Use plain sentences only: no links, markup or code.")
    inputs = templates.TEMPLATES[name]["inputs"]
    params = {k: min(s["max"], max(s["min"], s["min"] + round((tuning.params[k] - s["min"]) / s["step"]) * s["step"]))
              for k, s in inputs.items() if k in tuning.params and isfinite(tuning.params[k])}
    templates.check(name, params)
    return dict(params=params, why=tuning.why)


@cache
def tried(name: str) -> list[Row]:
    """A spread of settings with the model's own answers, so an AI chooses from results instead of guessing them.
    The baseline comes first. The lowest and highest answers found come last."""
    t, pick = templates.TEMPLATES[name], Random(1)
    steps = {k: [s["min"] + i * s["step"] for i in range(int((s["max"] - s["min"]) / s["step"]) + 1)] for k, s in t["inputs"].items()}
    average = lambda p: round(fmean(t["formula"](p)), 2)
    found = [t["baseline"]] + [{k: pick.choice(v) for k, v in steps.items()} for _ in range(20)]
    for best in (min, max):
        p = best(found[:21], key=average)
        for k in [*steps, *steps]:       # one input at a time, twice round
            p = best([{**p, k: v} for v in steps[k]], key=average)
        found.append(p)
    return [dict(params=p, average=average(p)) for p in found]


class Wish(BaseModel):
    wish: text(200, 3)


@router.post("/challenges/{cid}/tune")
def tune(cid: str, data: Wish, conn: Db, user: Contributor) -> Row:
    """Turn "make it gentler" into settings for this challenge's model. Nothing is run or saved."""
    get_challenge(conn, cid, user, public_only=True)
    protocol = active_protocol(conn, cid)
    name = protocol["template"] if protocol else ""
    if name not in templates.TEMPLATES or not enabled():
        raise HTTPException(409, "This one cannot be set in words yet. Use the sliders.")
    limit(user, "tune", 40, 86400)
    t = templates.TEMPLATES[name]
    model = dict(title=t["title"], note=t["note"], inputs=t["inputs"], measures=protocol["metric"],
                 better=protocol["direction"], tried=tried(name))
    result = ask_ai(user["id"], lambda problem: ai().tune(data.wish, model, problem), lambda answer: settle(name, answer))
    if not result:
        raise HTTPException(503, "Claude could not help just now. Use the sliders, or try again in a minute.")
    return dict(result[0], source=result[1])
