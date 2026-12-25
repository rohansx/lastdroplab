"""The planner: free by default, honest about what cannot be predicted, and an AI answer is never trusted."""
import pytest
from sqlalchemy import select

from lab import planner
from lab.db import engine, planner_calls

from conftest import API

GOOD = dict(starter="distance", title="Longest glide", category="Other", metric="Distance (m)", method="Throw five pairs.",
            plan=dict(constraints="Same thrower"), assumptions=["Indoors"])


def ask(c, question="Can a folded wing make my paper plane fly farther?"):
    return c.post(API + "/proposals", json=dict(question=question))


class Fake:
    cap = 1000

    def __init__(self, *answers):
        self.answers, self.problems = list(answers), []

    def tune(self, wish, model, problem):
        self.model = model
        return self.propose(wish, [], problem)

    def propose(self, question, starters, problem):
        self.problems.append(problem)
        a = self.answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return planner.Answer(data=a, cost=300, model="fake-1")


@pytest.fixture
def ai(monkeypatch):
    with engine.begin() as conn:
        conn.execute(planner_calls.delete())

    def use(*answers, budget=10_000):
        fake = Fake(*answers)
        monkeypatch.setattr(planner, "ai", lambda: fake)
        monkeypatch.setattr(planner, "MONTHLY_BUDGET", budget)
        return fake
    return use


def costs():
    with engine.connect() as conn:
        return sorted(conn.scalars(select(planner_calls.c.cost)), key=str)


def test_built_in_planner_is_free_and_picks_a_reviewed_test(maker, guest):
    assert ask(guest).status_code == 401
    r = ask(maker).json()
    assert (r["starter"], r["metric"], r["scene"], r["source"]) == ("distance", "Distance (m)", "paper-dart", "built-in")
    assert r["assumptions"] and not r["note"]
    assert ask(maker, "Why does my lunchbox leak in my bag?").json()["starter"] == "spill"
    assert ask(maker, "Which cup keeps chai hot for longer?").json()["starter"] == "time"
    unknown = ask(maker, "Is my sofa ugly or beautiful?").json()
    assert (unknown["starter"], unknown["metric"]) == ("other", "") and "reviewer" in unknown["assumptions"][0]
    listing = guest.get(API + "/starters").json()
    assert listing["ai"] is False and len(listing["items"]) == 3
    # A proposal is a brief that can be saved as it is.
    saved = maker.post(API + "/challenges", json=dict({k: r[k] for k in ("title", "category", "metric", "method", "plan")},
                                                      brief="Mine tumble."))
    assert saved.status_code == 201, saved.text


def test_a_prediction_is_refused_unless_a_tested_model_exists(maker):
    r = ask(maker, "Predict how far my new paper fold will glide").json()
    assert "cannot predict" in r["note"] and r["method"]
    vague = ask(maker, "Predict whether my sofa looks nice").json()
    assert "cannot predict" in vague["note"] and "way to measure" not in vague["note"] and not vague["method"]
    cup = ask(maker, "Calculate when the untippable cup slides").json()
    assert not cup["note"] and any(c["id"] == "68" and c["has_model"] for c in cup["similar"])


def test_a_good_ai_answer_is_used_and_its_cost_recorded(maker, ai):
    ai(GOOD)
    r = ask(maker).json()
    assert (r["source"], r["title"], r["plan"]["constraints"]) == ("fake-1", "Longest glide", "Same thrower")
    assert costs() == [300]


@pytest.mark.parametrize("bad", [
    dict(GOOD, command="rm -rf /"), dict(GOOD, starter="cfd"), dict(GOOD, method="See https://evil.example"), dict(GOOD, method="Visit evil.example/win"),
    dict(GOOD, title="<script>alert(1)</script>"), dict(GOOD, plan=dict(engine="x" * 401)), {}])
def test_a_bad_answer_gets_one_correction_then_the_built_in_planner(maker, ai, bad):
    fake = ai(bad, GOOD)
    assert ask(maker).json()["source"] == "fake-1"
    assert fake.problems[0] == "" and fake.problems[1]          # it is told what was wrong
    ai(bad, bad)
    assert ask(maker).json()["source"] == "built-in"


def test_an_outage_falls_back_and_keeps_the_money_held(maker, ai):
    ai(ConnectionError("down"))
    assert ask(maker).json()["source"] == "built-in"
    assert costs() == [None]


def test_the_monthly_budget_is_a_hard_stop(maker, ai):
    fake = ai(GOOD, GOOD, budget=1299)   # the first call holds 1000 and settles at 300; a second needs 1300
    assert ask(maker).json()["source"] == "fake-1"
    assert ask(maker).json()["source"] == "built-in"
    assert len(fake.answers) == 1


def test_a_busy_ai_never_holds_up_the_site(maker, ai):
    fake = ai(GOOD)
    held = [planner.AI_SLOTS.acquire(blocking=False) for _ in range(4)]
    try:
        assert ask(maker).json()["source"] == "built-in" and len(fake.answers) == 1
    finally:
        [planner.AI_SLOTS.release() for h in held if h]
    assert ask(maker).json()["source"] == "fake-1"                 # and the slots come back
    assert ask(maker, "????????").json()["title"] == "My question"


def test_off_without_a_budget(maker, ai):
    fake = ai(GOOD, budget=0)
    assert ask(maker).json()["source"] == "built-in" and len(fake.answers) == 1


def wish(c, words="Make it gentler", challenge="14"):
    return c.post(f"{API}/challenges/{challenge}/tune", json=dict(wish=words))


def test_a_wish_becomes_settings_the_model_allows(maker, guest, ai):
    fake = ai(dict(params=dict(width_mm=9999), why="A longer bump lifts the wheel slowly."),
              dict(params=dict(width_mm=203.7), why="A bit longer."))
    assert wish(guest).status_code == 401
    r = wish(maker).json()
    assert (r["params"], r["source"]) == (dict(width_mm=300), "fake-1") and r["why"].startswith("A longer")
    assert wish(maker).json()["params"] == dict(width_mm=200)        # onto the slider's steps
    assert costs() == [300, 300]
    # It is shown the model's own answers, starting with the baseline, so it need not guess them.
    assert fake.model["tried"][0] == dict(params=dict(width_mm=120), average=13.42) and fake.model["better"] == "lower"


@pytest.mark.parametrize("bad", [{}, dict(params={}, why="Nothing"), dict(params=dict(width_mm=200, mass=1), why="", extra=1),
                                 dict(params=dict(width_mm=200), why="See https://evil.example"),
                                 dict(params=dict(width_mm=float("nan")), why="Not a number")])
def test_a_bad_setting_gets_one_correction_then_an_honest_no(maker, ai, bad):
    fake = ai(bad, dict(params=dict(width_mm=200), why="Longer is gentler."))
    assert wish(maker).json()["params"] == dict(width_mm=200) and fake.problems[1]
    ai(bad, bad)
    assert wish(maker).status_code == 503


def test_words_need_a_model_and_an_ai(maker, ai):
    assert wish(maker).status_code == 409           # no AI on this site
    ai()
    assert wish(maker, challenge="26").status_code == 409        # no model for this challenge
