"""Studio: forks keep their parent, protocols choose their statistic, and the cup model is scored on the server."""
import pytest

from lab import scoring, templates

from conftest import API, evidence

FLIGHT = [[4.8, 5.3], [5.0, 5.4], [5.2, 4.7], [4.9, 5.6], [5.1, 5.1]]   # synthetic, from the Studio blueprint


def test_median_scoring_reports_wins_ties_and_losses():
    r = scoring.compare(FLIGHT, "higher", "ratio", "median")
    assert (r["baseline"], r["variant"]) == (5.0, 5.3)
    assert round(r["improvement"], 6) == 0.3 and round(r["percent"]) == 6
    assert (r["wins"], r["ties"], r["losses"]) == (3, 1, 1)
    lower = scoring.compare([[12, 7], [10, 8], [11, 6]])
    assert (lower["wins"], lower["ties"], lower["losses"]) == (3, 0, 0)   # lower is better: a smaller reading wins


def test_cup_model_fixture():
    pairs = templates.run("cup-tilt/1", dict(radius_mm=42))
    r = scoring.compare(pairs, "higher", "interval")
    assert (round(r["baseline"], 2), round(r["variant"], 2)) == (20.96, 25.03)


def test_flight_challenge_has_a_new_protocol_and_keeps_the_old_one(maker, guest):
    detail = guest.get(API + "/challenges/70").json()
    assert detail["title"] == "One sheet, longest flight"
    assert detail["protocol"]["version"] == 2 and detail["protocol"]["statistic"] == "median"
    assert detail["protocol"]["direction"] == "higher" and detail["protocol"]["min_pairs"] == 5
    old = guest.get(API + "/challenges/70/protocols").json()[-1]
    assert old["version"] == 1 and "target" in old["metric"]          # the accuracy contest stays readable
    r = maker.post(API + "/runs", json=dict(challenge_id="70", pairs=FLIGHT, notes="Hallway, hand launch",
                                            evidence_ids=[evidence(maker)]))
    assert r.status_code == 201, r.text
    assert r.json()["variant"] == 5.3 and r.json()["wins"] == 3
    mine = maker.get(API + "/challenges/70/runs").json()["items"][0]
    assert (mine["wins"], mine["ties"], mine["losses"], mine["statistic"]) == (3, 1, 1, "median")


def test_model_run_is_scored_on_the_server_and_ranks_as_a_model(maker, other, guest):
    assert guest.get(API + "/challenges/68").json()["model"]["inputs"]["radius_mm"]["max"] == 50
    assert guest.post(API + "/challenges/68/model-runs", json=dict(params=dict(radius_mm=42))).status_code == 401
    r = maker.post(API + "/challenges/68/model-runs", json=dict(params=dict(radius_mm=42)))
    assert r.status_code == 201, r.text
    assert (round(r.json()["baseline"], 2), round(r.json()["variant"], 2)) == (20.96, 25.03)
    again = maker.post(API + "/challenges/68/model-runs", json=dict(params=dict(radius_mm=42)))
    assert again.json()["id"] == r.json()["id"]                         # the same inputs are the same run
    fresh = other.post(API + "/challenges/68/model-runs", json=dict(params=dict(radius_mm=42))).json()
    assert fresh["id"] != r.json()["id"] and fresh["variant"] == r.json()["variant"]
    board = guest.get(API + "/challenges/68/runs").json()
    run = next(i for i in board["items"] if i["id"] == r.json()["id"])
    assert run["kind"] == "simulation" and run["ranked"] and run["params"] == dict(radius_mm=42)
    assert any(b["kind"] == "simulation" and r.json()["id"] in b["run_ids"] for b in board["rankings"])
    # A model cannot be "independently repeated": it gives the same answer every time.
    rep = other.post(API + "/runs", json=dict(challenge_id="68", pairs=[[1, 2]] * 3, notes="x", kind="simulation",
                                              repeat_of=r.json()["id"]))
    assert rep.status_code == 422 and "physical" in rep.json()["detail"]
    assert guest.get(API + "/challenges/68").json()["status"] == "open"   # a model run is not a first result


@pytest.mark.parametrize("params", [dict(radius_mm=51), dict(radius_mm=19), dict(), dict(radius_mm="42"),
                                    dict(radius_mm=42, extra=1), dict(radius_mm=float("inf"))])
def test_model_inputs_outside_the_reviewed_range_are_refused(maker, params):
    import json
    r = maker.post(API + "/challenges/68/model-runs", content=json.dumps(dict(params=params)),
                   headers={"content-type": "application/json"})
    assert r.status_code == 422, r.text


def test_model_runs_only_exist_where_a_template_is_qualified(maker):
    assert maker.get(API + "/challenges/1").json()["model"] is None
    assert maker.post(API + "/challenges/1/model-runs", json=dict(params=dict(radius_mm=42))).status_code == 409


def test_model_runs_earn_no_maker_credit(maker, guest):
    maker.post(API + "/challenges/68/model-runs", json=dict(params=dict(radius_mm=33)))
    assert all(m["handle"] != maker.handle for m in guest.get(API + "/leaderboard").json())


def test_fork_is_a_private_draft_that_remembers_its_parent(maker, other, guest):
    assert guest.post(API + "/challenges/70/fork").status_code == 401
    fork = maker.post(API + "/challenges/70/fork")
    assert fork.status_code == 201, fork.text
    fid = fork.json()["id"]
    mine = maker.get(f"{API}/challenges/{fid}").json()
    assert mine["status"] == "draft" and mine["title"].endswith("· fork") and mine["votes"] == 0
    assert mine["parent"] == dict(id="70", title="One sheet, longest flight")
    assert mine["metric"] == "Median forward distance (m)" and mine["can"]["edit"]
    for stranger in (other, guest):                                     # drafts stay private on every route
        for path in ("", "/runs", "/protocols", "/designs"):
            assert stranger.get(f"{API}/challenges/{fid}{path}").status_code == 404
    assert all(c["id"] != fid for c in guest.get(API + "/challenges?sort=newest").json()["items"])
