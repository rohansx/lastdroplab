"""Studio: forks keep their parent, protocols choose their statistic, and the cup model is scored on the server."""
from math import cos, pi, radians, sin, sqrt, tanh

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


def test_household_models_are_scored_on_the_server(maker):
    for cid, params, before, after in (("25", dict(mouth_mm=60, tea_ml=200), 6.56, 3.88), ("38", dict(curl_deg=120), 112.48, 18.87), ("17", dict(gap_mm=10, depth_mm=40), 8, 0), ("50", dict(weight_g=90), 68.4, 3.52), ("42", dict(open_deg=45), 88.58, 47.94)):
        r = maker.post(API + f"/challenges/{cid}/model-runs", json=dict(params=params))
        assert r.status_code == 201, r.text
        assert (r.json()["baseline"], r.json()["variant"]) == (pytest.approx(before, abs=.05), pytest.approx(after, abs=.05))


def test_walking_tea_matches_its_equations_stepped_through_time():
    """The template solves each wave exactly. Here the same springs are pushed forward in small steps instead."""
    for mouth, ml in ((80, 200), (90, 150), (50, 300)):
        r, dt = mouth / 2000, 5 / 20000
        deep = ml / 1e6 / (pi * r * r)
        for steps, known in zip((1.5, 1.9, 2.3), templates._walk(dict(mouth_mm=mouth, tea_ml=ml))):
            w, high = 2 * pi * steps, 0
            waves = [[0, 0, 9.81 * e / r * tanh(e * deep / r), part * r / 9.81] for e, part in templates.SLOSH]
            for i in range(20000):
                for wave in waves:
                    x, v, own2, share = wave
                    wave[1] += dt * (own2 * share * .005 * w * w * sin(w * (i + .5) * dt) - own2 * x - .04 * sqrt(own2) * v)
                    wave[0] += dt * wave[1]
                high = max(high, abs(sum(wave[0] for wave in waves)))
            assert known == pytest.approx(1000 * high, rel=.01)


@pytest.mark.parametrize("curl", (0, 40, 120))
def test_a_drooping_slice_has_the_least_energy_a_shape_can_have(curl):
    """The solver works from forces. A slice at rest must also be where bending energy plus height is lowest, whatever the nudge."""
    n, long, dough = 180, .18, 4000
    slopes = templates._droop(curl, dough)
    def stiff(wide):                              # added up strip by strip across the arc, not from the solver's formula
        r = .12 / radians(curl) if curl else 1e6
        heights = [r * (1 - cos(wide * .12 * ((k + .5) / 400 - .5) / r)) for k in range(400)]
        middle = sum(heights) / 400
        return 1 + 12 * sum((h - middle) ** 2 for h in heights) / 400 / .005 ** 2
    def energy(s):
        y = total = 0
        for i, (a, b) in enumerate(zip(s, s[1:])):
            wide = 1 - (i + .5) / n
            y -= sin((a + b) / 2) * long / n
            total += wide * stiffness[i] * ((b - a) * n / long) ** 2 / (2 * dough) + wide * (y + sin((a + b) / 2) * long / n / 2)
        return total
    stiffness = [stiff(1 - (i + .5) / n) for i in range(n)]
    rest = energy(slopes)
    for wave in (.5, 1, 1.5, 2.5):
        for size in (-.02, .02):
            assert energy([v + size * sin(wave * pi * i / n) for i, v in enumerate(slopes)]) > rest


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


def _scene(**change):
    return dict(dict(schemaVersion=1, template="paper-dart", templateVersion=1, styleVersion=1, seed=70,
                     params=dict(launchDeg=18), mode="preview"), **change)


def test_seeded_drawings_are_scenes_and_forks_inherit_them(maker, guest):
    assert guest.get(API + "/challenges/70").json()["scene"] == _scene()
    page = guest.get(API + "/challenges?size=50").json()["items"]
    assert {c["id"] for c in page[:6]} == {"1", "6", "26", "68", "70", "74"}   # the illustrated six lead the board
    listed = {c["id"]: c["scene"] for c in page}
    assert listed["1"]["template"] == "spoon-splash" and listed["2"] is None
    fid = maker.post(API + "/challenges/70/fork").json()["id"]
    assert maker.get(f"{API}/challenges/{fid}").json()["scene"] == _scene()   # same scene, same seed


@pytest.mark.parametrize("bad", [
    _scene(template="rm -rf"), _scene(templateVersion=2), _scene(params=dict(launchDeg=36)),
    _scene(params=dict(launchDeg=18, extra=1)), _scene(params={}), _scene(seed=0), _scene(mode="result"),
    _scene(svg="<script>alert(1)</script>"), _scene(params=dict(launchDeg="18")), "<svg/>",
    {k: v for k, v in _scene().items() if k != "seed"}])
def test_a_scene_must_name_a_registered_template_with_values_in_range(maker, bad):
    brief = dict(title="Dart with a longer nose", category="Outdoors", brief="Fold the nose over twice.", scene=bad)
    assert maker.post(API + "/challenges", json=brief).status_code == 422


def test_a_brief_can_carry_a_scene_or_none(maker):
    brief = dict(title="Swing a key on a string", category="Home", brief="Does a longer string swing slower?")
    scene = _scene(template="pendulum", params=dict(angleDeg=30), seed=12)
    cid = maker.post(API + "/challenges", json=dict(brief, scene=scene)).json()["id"]
    assert maker.get(f"{API}/challenges/{cid}").json()["scene"] == scene
    assert maker.patch(f"{API}/challenges/{cid}", json=dict(brief, scene=None)).status_code == 200
    assert maker.get(f"{API}/challenges/{cid}").json()["scene"] is None


def test_plan_fields_are_optional_forked_and_reach_the_protocol(maker, other, reviewer):
    brief = dict(title="Longest gliding envelope", category="Other", brief="Fold an envelope.", metric="Distance (m)")
    assert maker.post(API + "/challenges", json=dict(brief, plan=dict(shell="rm"))).status_code == 422
    assert maker.post(API + "/challenges", json=dict(brief, plan=dict(engine="x" * 401))).status_code == 422
    blank = maker.post(API + "/challenges", json=dict(brief, plan=dict(engine=" "))).json()["id"]
    assert maker.get(f"{API}/challenges/{blank}").json()["plan"] is None
    cid = maker.post(API + "/challenges", json=dict(brief, plan=dict(constraints="One envelope, no tape"))).json()["id"]
    maker.post(f"{API}/challenges/{cid}/submit")
    reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="publish", direction="higher", statistic="median",
                                                                        min_pairs=5))
    live = other.get(f"{API}/challenges/{cid}").json()
    assert live["protocol"]["constraints"] == "One envelope, no tape"
    assert (live["protocol"]["statistic"], live["protocol"]["min_pairs"]) == ("median", 5)
    fork = other.post(f"{API}/challenges/{cid}/fork").json()["id"]
    assert other.get(f"{API}/challenges/{fork}").json()["plan"]["constraints"] == "One envelope, no tape"


def test_failed_attempts_and_conditions_stay_with_the_run(maker):
    body = dict(challenge_id="70", pairs=FLIGHT, notes="Hall")
    assert maker.post(API + "/runs", json=dict(body, failed=-1)).status_code == 422
    rid = maker.post(API + "/runs", json=dict(body, failed=2, conditions="Hand launch, 1.5 m high")).json()["id"]
    run = maker.get(f"{API}/runs/{rid}").json()
    assert (run["failed"], run["conditions"]) == (2, "Hand launch, 1.5 m high")
    assert run["wins"] == 3                                   # reported beside the score, never mixed into it


def test_every_smooth_floor_has_a_turn_that_stops_the_wobble():
    f = templates._wobbly_chair
    at = lambda deg: f(dict(turn_a_deg=deg, turn_b_deg=deg, turn_c_deg=deg))
    assert all(v > 2 for v in at(0)) and at(90) == pytest.approx(at(0))     # a quarter turn only swaps the diagonals
    for floor in range(3):
        assert min(at(deg)[floor] for deg in range(91)) < 0.1


def test_a_thick_cup_keeps_chai_hot_only_once_it_is_warm():
    cool = templates._cooling
    assert cool(80, 8, 0, 25) < cool(80, 1, 0, 25) and cool(80, 8, 50, 25) > cool(80, 1, 50, 25)
    assert cool(80, 4, 0, 15) < cool(80, 4, 0, 25) < cool(80, 4, 0, 35)                 # a warmer room, a slower cup
    assert cool(80, 4, 0, 25) == pytest.approx(cool(80, 4, 0, 25, step=0.1), rel=0.01)   # the step size is fine enough
    spec = templates.TEMPLATES["chai-cooling/1"]["inputs"]
    every = [dict(mouth_mm=m, wall_mm=w, warm_c=c) for m in range(50, 101, 2) for w in range(1, 9) for c in range(0, 51, 5)]
    assert len(every) == 2288 and set(spec) == set(every[0])
    # The browser's search has to land here too: e2e/simulation.spec.ts checks that it does.
    assert max(every, key=lambda p: sum(cool(*p.values(), room, 20) for room in (15, 25, 35))) == dict(mouth_mm=50, wall_mm=8, warm_c=50)


def test_chai_cooling_follows_a_published_set_of_mug_readings():
    # Ledford, University of Georgia: 14.1 cubic inches of water in a 3 inch mug, room 70 F. Read from minute 5, once the
    # mug itself is hot. Its wall is not given, so any ordinary one has to do. Nothing in the model was fitted to this.
    celsius = lambda f: (f - 32) / 1.8
    room, start = celsius(70), celsius(188)
    for wall in (3, 4, 5):
        for minutes, fahrenheit in ((5, 169), (10, 153), (15, 144), (20, 135), (25, 127), (30, 123), (35, 118)):
            reading = celsius(fahrenheit)
            reach = lambda t: templates._cooling(76.2, wall, start - room, room, 1, ml=231, pour=start, until=t)
            assert reach(reading + 1.5) < minutes < reach(reading - 1.5)      # within 1.5 C at every reading


def test_a_new_seeded_challenge_starts_with_its_model(guest):
    chai = guest.get(f"{API}/challenges/80").json()
    assert (chai["protocol"]["version"], chai["protocol"]["unit"], chai["protocol"]["direction"]) == (2, "min", "higher")
    assert chai["model"]["template"] == "chai-cooling/1"


def test_streams_land_in_the_bowl_where_geometry_says():
    from math import atan, degrees, sqrt, tan, radians
    f, g = templates._bowl, 9.81
    flat = f(dict(near_deg=0, far_deg=0))
    assert flat[:2] == pytest.approx([degrees(atan(sqrt(2 * g * 0.25) / v)) for v in (0.6, 1.0)], abs=0.2)     # onto a flat tray
    wall = f(dict(near_deg=60, far_deg=60))
    assert wall[2] == pytest.approx(90 - degrees(atan(g * 0.3 / 1.3 ** 2)), abs=0.01)                          # the back wall
    for lean in (10, 30):                                                                                    # a straight slope
        for v, got in zip((0.6, 1.0), f(dict(near_deg=lean, far_deg=lean), deepest=1000)):
            s = tan(radians(lean))
            x = v * v / g * (s + sqrt(s * s + 2 * g * 0.25 / v ** 2))
            if x < 0.3:
                assert got == pytest.approx(abs(degrees(atan(g * x / v ** 2)) - lean), abs=0.2)
    shapes = {(a, b): f(dict(near_deg=a, far_deg=b)) for a in range(0, 71, 5) for b in range(0, 71, 5)}
    assert min(shapes, key=lambda s: sum(shapes[s])) == (35, 70)     # a real design problem: the best front slope is not an extreme
    assert sum(max(angles) <= 30 for angles in shapes.values()) == 8 and min(shapes[0, 0]) > 30      # winnable, but not by luck


def test_the_bowl_challenge_offers_its_model(guest):
    bowl = guest.get(f"{API}/challenges/5").json()
    assert (bowl["protocol"]["version"], bowl["protocol"]["unit"], bowl["protocol"]["direction"]) == (2, "°", "lower")
    assert bowl["model"]["template"] == "splash-bowl/1"
