"""Server runs: quotes, limits and a worker that survives failures. The provider here is a stand-in; nothing is paid for."""
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import select

from lab import compute, templates, worker
from lab.db import engine, jobs, quotes, runs
from lab.deps import now

from conftest import API, client

CUP = dict(radius_mm=42)


@pytest.fixture(autouse=True)
def switched_on(monkeypatch):
    monkeypatch.setitem(templates.TEMPLATES["cup-tilt/1"], "modes", ("quick", "standard"))
    monkeypatch.setattr(compute, "DAILY_BUDGET", 10 * compute.USD)
    monkeypatch.setattr(compute, "TOTAL_BUDGET", 10 * compute.USD)
    with engine.begin() as conn:
        conn.execute(jobs.delete())
        conn.execute(quotes.delete())


class Fake:
    """Finishes after `polls` checks. `billed` is what stop() reports; None means the provider cannot say."""
    def __init__(self, polls=0, billed=7.0, result=None):
        self.polls, self.billed, self.result, self.stopped = polls, billed, result, []

    def start(self, job_id, template, params, mode):
        self.pairs = templates.run(template, params)

    def poll(self, job_id):
        self.polls -= 1
        return None if self.polls >= 0 else self.result or worker.Result(3.5, self.pairs)

    def stop(self, job_id):
        self.stopped.append(job_id)
        return self.billed


def ask(c, mode="quick", **extra):
    return c.post(f"{API}/challenges/68/quotes", json=dict(dict(params=CUP, mode=mode, fresh=True), **extra))


def begin(c, mode="quick"):
    r = c.post(f"{API}/quotes/{ask(c, mode).json()['id']}/start")
    assert r.status_code == 201, r.text
    return r.json()["id"]


def job(jid):
    with engine.connect() as conn:
        return conn.execute(select(jobs).where(jobs.c.id == jid)).mappings().one()


def results(c):
    with engine.connect() as conn:
        return conn.execute(select(runs).where(runs.c.performer == c.uid)).mappings().all()


def test_caps_are_exact():
    assert [compute.cap(m) for m in ("quick", "standard")] == [4_440_000, 44_400_000]
    assert compute.cost("quick", 3.5) == 129_500 and compute.cost("quick", 0) == 0


def test_a_run_from_quote_to_public_result(maker, other, guest):
    assert guest.post(f"{API}/challenges/68/quotes", json=dict(params=CUP, mode="quick")).status_code == 401
    assert maker.post(f"{API}/challenges/68/model-runs", json=dict(params=CUP)).status_code == 409   # not in the API process
    q = ask(maker).json()
    assert (q["cap"], q["max_seconds"], q["runs_left"]) == (4_440_000, 120, 5)
    assert other.post(f"{API}/quotes/{q['id']}/start").status_code == 404
    first = maker.post(f"{API}/quotes/{q['id']}/start").json()
    assert maker.post(f"{API}/quotes/{q['id']}/start").json()["id"] == first["id"]   # a retry starts nothing new
    assert other.get(f"{API}/jobs/{first['id']}").status_code == 404
    claimed = worker.claim()
    assert claimed["id"] == first["id"] and worker.claim() is None
    worker.execute(Fake(polls=1), claimed, pause=0)
    done = maker.get(f"{API}/jobs/{first['id']}").json()
    assert (done["state"], done["settled"]) == ("done", 129_500)
    run = guest.get(f"{API}/runs/{done['run']}").json()
    assert run["kind"] == "simulation" and round(run["variant"], 2) == 25.03
    # The same question is answered from file, for anyone, free. Asking for a fresh run is a new job.
    again = other.post(f"{API}/challenges/68/quotes", json=dict(params=CUP, mode="quick")).json()
    assert (again["cached_run"], again["cap"], again["id"]) == (done["run"], 0, None)
    assert ask(other).json()["id"]


def test_off_by_default_and_only_for_qualified_templates(maker, monkeypatch):
    assert maker.post(f"{API}/challenges/1/quotes", json=dict(params={}, mode="quick")).status_code == 409
    assert ask(maker, params=dict(radius_mm=500)).status_code == 422
    assert ask(maker, mode="gpu").status_code == 422
    monkeypatch.setattr(compute, "TOTAL_BUDGET", 0)
    r = ask(maker)
    assert r.status_code == 503 and "switched off" in r.json()["detail"]


def test_quotes_expire_and_follow_the_method(maker, monkeypatch):
    q = ask(maker).json()["id"]
    with engine.begin() as conn:
        conn.execute(quotes.update().where(quotes.c.id == q).values(expires=now() - timedelta(seconds=1)))
    assert maker.post(f"{API}/quotes/{q}/start").status_code == 409
    q = ask(maker).json()["id"]
    monkeypatch.setattr(compute, "RATES", "cpu-next")
    assert maker.post(f"{API}/quotes/{q}/start").status_code == 409


def test_daily_limits(maker, monkeypatch):
    for _ in range(5):
        begin(maker)
        worker.execute(Fake(), worker.claim(), pause=0)
    r = ask(maker)
    assert r.status_code == 429 and "midnight" in r.json()["detail"] and 0 < int(r.headers["retry-after"]) <= 86401
    fresh = client("frugal")
    monkeypatch.setattr(compute, "ALLOWANCE", compute.cap("quick"))
    assert ask(fresh, "standard").status_code == 429 and ask(fresh).status_code == 201


@pytest.mark.parametrize("ceiling", ["DAILY_BUDGET", "TOTAL_BUDGET"])
def test_a_waiting_job_holds_its_whole_cap(maker, other, monkeypatch, ceiling):
    monkeypatch.setattr(compute, ceiling, compute.cap("quick") + 1)
    begin(maker)
    assert ask(other).status_code == 503


def test_two_requests_cannot_both_take_the_last_slot(monkeypatch):
    people = [client(f"rush{n}") for n in range(6)]
    waiting = [(c, ask(c).json()["id"]) for c in people]
    monkeypatch.setattr(compute, "DAILY_BUDGET", compute.cap("quick"))   # room for exactly one
    with ThreadPoolExecutor(6) as pool:
        codes = sorted(pool.map(lambda w: w[0].post(f"{API}/quotes/{w[1]}/start").status_code, waiting))
    assert codes == [201] + [503] * 5


def test_cancel(maker):
    early = begin(maker)
    assert maker.post(f"{API}/jobs/{early}/cancel").json()["state"] == "cancelled"
    assert (job(early)["settled"], job(early)["counts"]) == (0, False)   # nothing started, so the slot comes back
    late, claimed, provider = begin(maker), worker.claim(), Fake(polls=99)
    assert maker.post(f"{API}/jobs/{late}/cancel").json()["state"] == "running"
    worker.execute(provider, claimed, pause=0)
    assert provider.stopped == [late]
    assert (job(late)["state"], job(late)["settled"], job(late)["counts"]) == ("cancelled", 259_000, True)
    assert maker.post(f"{API}/jobs/{late}/cancel").json()["state"] == "cancelled" and not results(maker)


def test_timeout_stops_the_sandbox(maker, monkeypatch):
    jid, provider = begin(maker), Fake(polls=99)
    monkeypatch.setitem(compute.MODES, "quick", (2, 2, -1))
    worker.execute(provider, worker.claim(), pause=0)
    assert provider.stopped == [jid] and job(jid)["state"] == "failed" and not results(maker)


def test_a_stop_never_costs_more_than_was_held(maker):
    """A provider that cannot say how long a job ran answers with its longest mode."""
    jid = begin(maker)
    worker.stop(Fake(billed=600), worker.claim(), "failed")
    assert job(jid)["settled"] == job(jid)["cap"] == compute.cap("quick")


def test_a_dead_worker_leaves_no_result_and_its_late_callback_changes_nothing(maker):
    jid = begin(maker)
    claimed = worker.claim()
    worker.sweep(Fake())
    assert job(jid)["state"] == "running"                       # still fresh
    with engine.begin() as conn:
        conn.execute(jobs.update().where(jobs.c.id == jid).values(heartbeat=now() - timedelta(minutes=5)))
    worker.sweep(Fake(billed=None))
    assert (job(jid)["state"], job(jid)["settled"]) == ("uncertain", None)   # provider unsure: keep the money held
    with engine.begin() as conn:
        conn.execute(jobs.update().where(jobs.c.id == jid).values(heartbeat=now() - timedelta(minutes=5)))
    worker.sweep(Fake())
    closed = job(jid)
    assert (closed["state"], closed["settled"], closed["counts"]) == ("failed", 259_000, False)
    assert not worker.settle(claimed, "done", 99, pairs=[[1, 2]] * 3)
    assert job(jid) == closed and not results(maker)


def age(jid):
    with engine.begin() as conn:
        conn.execute(jobs.update().where(jobs.c.id == jid).values(heartbeat=now() - timedelta(minutes=5)))


def test_a_stalled_worker_cannot_publish_after_the_sweeper_takes_over(maker):
    jid = begin(maker)
    claimed = worker.claim()
    age(jid)
    worker.sweep(Fake(billed=None))
    provider = Fake()
    worker.execute(provider, claimed, pause=0)                   # it wakes up holding a finished result
    assert job(jid)["state"] == "uncertain" and not results(maker)


def test_a_sandbox_that_appears_after_the_sweep_is_stopped(maker):
    jid = begin(maker)
    claimed = worker.claim()
    age(jid)
    worker.sweep(Fake(billed=0))
    late = Fake(polls=5)
    worker.execute(late, claimed, pause=0)
    assert late.stopped == [jid] and job(jid)["settled"] == 0


@pytest.mark.parametrize("unsure_first", [True, False])
def test_a_cancelled_run_stays_used_when_the_stop_is_uncertain_or_the_worker_dies(maker, unsure_first):
    jid = begin(maker)
    claimed = worker.claim()
    maker.post(f"{API}/jobs/{jid}/cancel")
    if unsure_first:
        worker.execute(Fake(polls=9, billed=None), claimed, pause=0)
        assert job(jid)["state"] == "uncertain"
    age(jid)
    worker.sweep(Fake())
    assert (job(jid)["state"], job(jid)["counts"]) == ("cancelled", True)


def test_a_provider_crash_gives_the_run_back(maker):
    class Down(Fake):
        def start(self, *_):
            raise ConnectionError("unreachable")
    jid = begin(maker)
    worker.execute(Down(billed=0), worker.claim(), pause=0)
    assert (job(jid)["state"], job(jid)["counts"], job(jid)["error"]) == ("failed", False, worker.FAULT)


def test_settling_twice_charges_and_publishes_once(maker):
    begin(maker)
    claimed = worker.claim()
    pairs = templates.run("cup-tilt/1", CUP)
    assert worker.settle(claimed, "done", 2, pairs=pairs) and not worker.settle(claimed, "done", 50, pairs=pairs)
    assert job(claimed["id"])["settled"] == compute.cost("quick", 2) and len(results(maker)) == 1


@pytest.mark.parametrize("bad", [worker.Result(2, error="Solver diverged"), worker.Result(2, [[float("nan"), 1]]), worker.Result(2)])
def test_a_bad_result_is_never_published(maker, bad):
    jid = begin(maker)
    worker.execute(Fake(result=bad), worker.claim(), pause=0)
    assert (job(jid)["state"], job(jid)["settled"], job(jid)["counts"]) == ("failed", 74_000, True)
    assert not results(maker)


def test_the_local_provider_runs_the_formula(maker):
    jid = begin(maker)
    worker.execute(worker.load_provider(), worker.claim(), pause=0)
    assert job(jid)["state"] == "done" and round(results(maker)[0]["variant"], 2) == 25.03


def simulate(c, monkeypatch, command):
    monkeypatch.setenv("LDL_ENGINE", command)
    q = c.post(f"{API}/challenges/74/quotes", json=dict(params=dict(corner_mm=5), mode="quick", fresh=True)).json()
    c.post(f"{API}/quotes/{q['id']}/start")
    claimed = worker.claim()
    worker.execute(worker.Local(), claimed, pause=0)
    return c.get(f"{API}/jobs/{claimed['id']}").json()


def test_a_simulation_names_its_engines_and_never_falls_back_to_the_formula(maker, guest, monkeypatch, tmp_path):
    missing = simulate(maker, monkeypatch, "")
    assert missing["state"] == "failed" and "not installed" in missing["error"] and not results(maker)
    (tmp_path / "engine.py").write_text(
        "import json, sys; json.load(sys.stdin); print(json.dumps(dict(pairs=[[8.28, 6.21]] * 3, detail='Rapier and MuJoCo agree.', "
        "replay=dict(case='50 mm wheel', frame_ms=25, frames=[[[0, 25, 0], [1, 26, .1]]] * 2))))")
    done = simulate(maker, monkeypatch, f"{sys.executable} {tmp_path / 'engine.py'}")
    run = guest.get(f"{API}/runs/{done['run']}").json()
    assert (run["kind"], round(run["improvement"], 2)) == ("simulation", 2.07) and "Rapier and MuJoCo agree." in run["notes"]
    replay = guest.get(f"{API}/runs/{done['run']}/replay").json()
    assert run["has_replay"] and "replay" not in run and replay["params"] == [dict(corner_mm=0), dict(corner_mm=5)]
    assert replay["frames"][1][1] == [1, 26, 0.1] and guest.get(f"{API}/runs/nope/replay").status_code == 404
    (tmp_path / "engine.py").write_text("""print('{"error": "The two engines disagree."}')""")
    assert simulate(maker, monkeypatch, f"{sys.executable} {tmp_path / 'engine.py'}")["error"] == "The two engines disagree."


def test_a_challenge_says_whether_its_simulation_can_run(guest, monkeypatch):
    model = guest.get(f"{API}/challenges/14").json()["model"]
    assert (model["template"], model["modes"], model["engines"], model["available"]) == (
        "speed-bump/1", ["quick"], "Rapier and MuJoCo", True)
    monkeypatch.setattr(compute, "DAILY_BUDGET", 0)
    assert guest.get(f"{API}/challenges/14").json()["model"]["available"] is False


def test_known_answers():
    assert [round(v, 2) for v in templates._square_wheel(dict(corner_mm=0))] == [8.28, 10.36, 12.43]
    assert [round(v, 2) for v in templates._speed_bump(dict(width_mm=120))] == [10, 12.47, 17.77]
    assert [round(v, 2) for v in templates._speed_bump(dict(width_mm=300))] == [10, 10, 10]    # long enough to keep the wheel down
    assert [round(v, 2) for v in templates._tanker(dict(dividers=0))] == [10.27, 15.41, 20.55]
    with pytest.raises(templates.Invalid, match="steps of 1"):      # the engine takes whole dividers only, and costs money to ask
        templates.check("tanker/1", dict(dividers=1.5))


def test_a_broken_replay_is_dropped():
    good = dict(case="x", frame_ms=25, frames=[[[0, 1, 2]] * 2] * 2)
    assert worker.motion(good, "square-wheel/1", {})["frames"] == good["frames"]
    water = dict(good, frames=[[[100] * 11] * 2] * 2)
    assert worker.motion(water, "tanker/1", {})["frames"] == water["frames"]
    for bad in (None, {}, dict(good, frames=[[[0, 1, 2]] * 2]), dict(good, frames=[[[0, 1]] * 2] * 2), dict(good, frame_ms=0),
                dict(good, frames=[[[0, 1, float("nan")]] * 2] * 2), dict(good, frames=[[[0, 1, 2]] * 401] * 2)):
        assert worker.motion(bad, "square-wheel/1", {}) is None
