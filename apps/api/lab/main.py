from contextlib import asynccontextmanager
from hashlib import sha256
from secrets import token_hex
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .db import bootstrap, challenges, engine, entries, votes


@asynccontextmanager
async def lifespan(app):
    bootstrap()
    yield


app = FastAPI(title="Last Drop Lab", lifespan=lifespan)
prefix = "/api/v1/challenges"
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]


class Idea(BaseModel):
    title: Text = Field(max_length=100)
    category: Literal["Kitchen", "Bathroom", "Home", "Outdoors", "Other"]
    metric: Text = Field(max_length=100)
    brief: Text
    method: Text


class Comment(BaseModel):
    body: Text


class Run(Comment):
    baseline: float = Field(ge=0, allow_inf_nan=False)
    variant: float = Field(ge=0, allow_inf_nan=False)


@app.middleware("http")
async def browser_identity(request: Request, call_next):
    cookie = request.cookies.get("ldl")
    key = cookie or token_hex(24)
    request.state.visitor = sha256(key.encode()).hexdigest()
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    if not cookie:
        response.set_cookie("ldl", key, httponly=True, samesite="lax", max_age=31536000)
    return response


def require(conn, cid):
    if not conn.scalar(select(challenges.c.id).where(challenges.c.id == cid)):
        raise HTTPException(404, "Unknown challenge")


@app.get(prefix)
def catalog(request: Request):
    with engine.connect() as conn:
        counts = dict(conn.execute(select(votes.c.challenge, func.count()).group_by(votes.c.challenge)).all())
        mine = set(conn.scalars(select(votes.c.challenge).where(votes.c.visitor == request.state.visitor)))
        return [dict(row, votes=counts.get(row.id, 0), voted=row.id in mine)
                for row in conn.execute(select(challenges)).mappings()]


@app.post(prefix, status_code=201)
def create(idea: Idea):
    cid = str(uuid4())
    with engine.begin() as conn:
        conn.execute(challenges.insert().values(id=cid, **idea.model_dump()))
    return {"id": cid}


@app.put(prefix + "/{cid}/vote")
@app.delete(prefix + "/{cid}/vote")
def vote(cid: str, request: Request):
    visitor = request.state.visitor
    with engine.begin() as conn:
        require(conn, cid)
        if request.method == "PUT":
            insert = pg_insert if engine.dialect.name == "postgresql" else sqlite_insert
            conn.execute(insert(votes).values(challenge=cid, visitor=visitor).on_conflict_do_nothing())
        else:
            conn.execute(votes.delete().where(votes.c.challenge == cid, votes.c.visitor == visitor))
    return {"voted": request.method == "PUT"}


@app.get(prefix + "/{cid}/entries")
def activity(cid: str):
    with engine.connect() as conn:
        require(conn, cid)
        query = select(entries).where(entries.c.challenge == cid).order_by(entries.c.id.desc())
        return [dict(row) for row in conn.execute(query).mappings()]


def save(cid, kind, data):
    with engine.begin() as conn:
        require(conn, cid)
        result = conn.execute(entries.insert().values(challenge=cid, kind=kind, **data.model_dump()))
        return {"id": result.inserted_primary_key[0]}


@app.post(prefix + "/{cid}/comments", status_code=201)
def comment(cid: str, data: Comment):
    return save(cid, "comment", data)


@app.post(prefix + "/{cid}/runs", status_code=201)
def run(cid: str, data: Run):
    return save(cid, "run", data)
