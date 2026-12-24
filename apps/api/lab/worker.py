"""Runs queued compute jobs, in its own process: `python -m lab.worker`.

LDL_COMPUTE_PROVIDER names the provider as `module:Class`. The default runs on this machine and costs nothing real;
the hosted site plugs its paid provider in here. Every provider call is keyed by the
job id, so a sandbox can still be found and stopped after the worker that started it has died.
"""
import json
import logging
import os
import shlex
import subprocess
import time
from dataclasses import dataclass
from datetime import timedelta
from math import isfinite
from importlib import import_module
from typing import Protocol

from sqlalchemy import select

from . import compute, scoring, templates
from .db import bootstrap, engine, jobs, new_id, protocols, runs
from .deps import Row, now

logger = logging.getLogger("lab.worker")
STALE = timedelta(seconds=60)   # a job with no heartbeat for this long has lost its worker
MARGIN = 15                     # seconds kept back from the paid-for time, to stop a sandbox before the cap is reached
FAULT = "The lab had a problem running this. It did not use up a run."


@dataclass(frozen=True)
class Result:
    seconds: float                  # billed time, including setup
    pairs: list | None = None
    error: str = ""
    detail: str = ""                # which engines ran and how closely they agreed, kept with the result
    replay: dict | None = None      # the motion behind one reading; see motion()


class Provider(Protocol):
    """A paid provider must itself kill a job once MODES[mode] seconds are billed, setup included, whatever happens
    here. That hard limit is what keeps the cost within the reserved cap."""
    def start(self, job_id: str, template: str, params: Row, mode: str) -> None: ...
    def poll(self, job_id: str) -> Result | None: ...       # None while it is still running
    def stop(self, job_id: str) -> float | None: ...        # billed seconds once surely stopped; None if unknown


class Local:
    """Runs here, for development and self-hosting. A simulated model needs LDL_ENGINE, e.g. "python engine/run.py"."""

    def __init__(self):
        self.results: dict[str, Result] = {}

    def start(self, job_id, template, params, mode):
        began, command = time.monotonic(), shlex.split(os.getenv("LDL_ENGINE", ""))
        if "engines" not in templates.TEMPLATES[template]:
            out = dict(pairs=templates.run(template, params))
        elif command:
            done = subprocess.run(command, input=json.dumps(dict(template=template, params=params)), text=True,
                                  capture_output=True, timeout=45)      # inside STALE: this call sends no heartbeat
            out = json.loads(done.stdout)
        else:   # never pass a formula off as a simulation
            out = dict(error="The physics engine is not installed here. See engine/README.md.")
        self.results[job_id] = Result(seconds=time.monotonic() - began, **out)

    def poll(self, job_id):
        return self.results.pop(job_id, None)

    def stop(self, job_id):
        self.results.pop(job_id, None)
        return 0.0


def claim() -> Row | None:
    """Take the oldest queued job. The state is checked again as it is written, so two workers cannot both win."""
    oldest = select(jobs.c.id).where(jobs.c.state == "queued").order_by(jobs.c.created, jobs.c.id).limit(1)
    with engine.begin() as conn:
        row = conn.execute(jobs.update().where(jobs.c.id == oldest.scalar_subquery(), jobs.c.state == "queued")
                           .values(state="running", claim=new_id(), heartbeat=now()).returning(jobs)).mappings().first()
        return row and dict(row, template=conn.scalar(
            select(protocols.c.template).where(protocols.c.id == row["protocol"])))


def motion(replay: dict | None, template: str, params: dict) -> dict | None:
    """A replay fit to store: two short tracks of [x, y, turn], or of water heights. Anything else is dropped, and the result stands without it."""
    try:
        tracks = [[[float(n) for n in f] for f in track] for track in replay["frames"]]
        ok = (len(tracks) == 2 and all(1 < len(t) <= 400 for t in tracks) and 0 < replay["frame_ms"] <= 1000
              and 3 <= len(tracks[0][0]) <= 20
              and all(len(f) == len(tracks[0][0]) and all(isfinite(n) for n in f) for t in tracks for f in t))
        return dict(template=template, case=str(replay["case"])[:40], frame_ms=float(replay["frame_ms"]), frames=tracks,
                    params=[templates.TEMPLATES[template]["baseline"], params]) if ok else None
    except (KeyError, TypeError, ValueError):
        return None


def settle(job: Row, state: str, seconds: float, *, pairs: list | None = None, error: str = "", detail: str = "",
           replay: dict | None = None, counts: bool = True) -> bool:
    """Close a job once, with its cost and result in one commit. A late or repeated call changes nothing."""
    with engine.begin() as conn:
        won = conn.execute(jobs.update().where(
            jobs.c.id == job["id"], jobs.c.claim == job["claim"], jobs.c.settled.is_(None),
            jobs.c.state.in_(("running", "uncertain"))).values(
                state=state, settled=compute.cost(job["mode"], seconds), error=error[:300], counts=counts)).rowcount
        if not won:
            return False
        if state == "done":
            p = conn.execute(select(protocols).where(protocols.c.id == job["protocol"])).mappings().one()
            score = scoring.compare(pairs, p["direction"], p["scale"], p["statistic"])   # scored here, not by the sandbox
            rid = conn.execute(runs.insert().values(
                challenge=job["challenge"], protocol=job["protocol"], performer=job["user"], kind="simulation",
                state="accepted", notes=f"{p['template']} server run, {job['mode']}. {detail[:600]}".strip(), pairs=pairs, pairs_n=len(pairs),
                params=job["params"], replay=motion(replay, p["template"], job["params"]), **{k: score[k] for k in ("baseline", "variant", "improvement", "percent")}
            )).inserted_primary_key[0]
            conn.execute(jobs.update().where(jobs.c.id == job["id"]).values(run=rid))
    return True


def stop(provider: Provider, job: Row, state: str, *, error: str = "", counts: bool = True) -> None:
    """Stop the sandbox and settle. If the provider cannot confirm it, keep the money held and try again later."""
    try:
        seconds = provider.stop(job["id"])
    except Exception:
        logger.exception("Could not stop job %s", job["id"])
        seconds = None
    if seconds is not None:   # the provider's own hard limit bounds the bill, even when it cannot say what a job used
        settle(job, state, min(seconds, compute.MODES[job["mode"]][2]), error=error, counts=counts)
        return
    with engine.begin() as conn:
        conn.execute(jobs.update().where(jobs.c.id == job["id"], jobs.c.claim == job["claim"], jobs.c.settled.is_(None))
                     .values(state="uncertain", error=error[:300], counts=counts, heartbeat=now()))


# ponytail: one job at a time in each worker, and start() must return within STALE. Run more workers for more slots.
def execute(provider: Provider, job: Row, pause: float = 2) -> None:
    deadline = time.monotonic() + compute.MODES[job["mode"]][2] - MARGIN
    try:
        provider.start(job["id"], job["template"], job["params"], job["mode"])
        while (result := provider.poll(job["id"])) is None:
            with engine.begin() as conn:
                cancelled = conn.execute(jobs.update().where(
                    jobs.c.id == job["id"], jobs.c.claim == job["claim"], jobs.c.state == "running")
                    .values(heartbeat=now()).returning(jobs.c.cancel)).first()
            if cancelled is None:   # the sweeper took it over, perhaps before the sandbox existed
                provider.stop(job["id"])
                return
            if cancelled[0]:
                return stop(provider, job, "cancelled")
            if time.monotonic() > deadline:
                return stop(provider, job, "failed", error="It ran out of time.")
            time.sleep(pause)
        # The provider worked but the model did not finish: that is a used run, or bad inputs could be retried for ever.
        if result.error or not result.pairs:
            settle(job, "failed", result.seconds, error=result.error or "No result came back.")
            return
        try:
            settle(job, "done", result.seconds, pairs=result.pairs, detail=result.detail, replay=result.replay)
        except scoring.Invalid as problem:
            settle(job, "failed", result.seconds, error=str(problem))
    except Exception:
        logger.exception("Job %s failed", job["id"])
        stop(provider, job, "failed", error=FAULT, counts=False)


def sweep(provider: Provider) -> None:
    """Close jobs whose worker vanished. They never produce a result."""
    lost = lambda: (jobs.c.state.in_(("running", "uncertain")), jobs.c.settled.is_(None), jobs.c.heartbeat < now() - STALE)
    with engine.connect() as conn:
        stale = conn.scalars(select(jobs.c.id).where(*lost())).all()
    for jid in stale:
        with engine.begin() as conn:   # take the claim first, so the old worker can no longer settle or publish
            job = conn.execute(jobs.update().where(jobs.c.id == jid, *lost())
                               .values(claim=new_id(), heartbeat=now()).returning(jobs)).mappings().first()
        if not job:   # its worker came back, or another sweeper has it
            continue
        # An uncertain job already knows whether it used up a run. A lost one did only if the member had cancelled it.
        known = job["state"] == "uncertain"
        stop(provider, dict(job), "cancelled" if job["cancel"] else "failed",
             error=job["error"] if known else "" if job["cancel"] else FAULT,
             counts=job["counts"] if known else job["cancel"])


def load_provider() -> Provider:
    name = os.getenv("LDL_COMPUTE_PROVIDER")
    if not name:
        return Local()
    module, _, attribute = name.partition(":")
    return getattr(import_module(module), attribute)()


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    bootstrap()
    provider = load_provider()
    logger.info("Worker ready with %s", type(provider).__name__)
    while True:
        try:
            sweep(provider)
            job = claim()
            if job:
                execute(provider, job)
                continue
        except Exception:   # a database restart must not end the worker
            logger.exception("Worker pass failed")
        time.sleep(2)


if __name__ == "__main__":
    main()
