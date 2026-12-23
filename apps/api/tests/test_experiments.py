import pytest
from conftest import API, GOLDEN, evidence, png, post_run

from lab import scoring

C = API + "/challenges"


def test_scoring_fixture():
    scoring.demo()


def accept(reviewer, rid, action="accept", note=""):
    return reviewer.post(f"{API}/review/runs/{rid}", json=dict(action=action, note=note))


def test_golden_run_is_scored_on_the_server(maker, guest, reviewer):
    r = post_run(maker, "10")
    assert r.status_code == 201
    body = r.json()
    assert (body["baseline"], body["variant"], body["improvement"]) == (11, 7, 4)
    assert round(body["percent"], 1) == 36.4 and body["state"] == "pending" and body["unit"] == ""
    rid = body["id"]
    # Pending runs are private: a guest sees nothing, even with the direct URL.
    assert guest.get(f"{API}/runs/{rid}").status_code == 404
    assert guest.get(C + "/10/runs").json()["items"] == []
    assert maker.get(f"{API}/runs/{rid}").json()["mine"] is True
    asset = maker.get(f"{API}/runs/{rid}").json()["evidence"][0]["id"]
    assert guest.get(f"{API}/assets/{asset}").status_code == 404

    assert accept(maker, rid).status_code == 403
    done = accept(reviewer, rid).json()
    assert (done["state"], done["challenge_status"]) == ("accepted", "testing")   # first accepted run starts Testing
    shown = guest.get(C + "/10/runs").json()
    assert shown["items"][0]["ranked"] is True and shown["items"][0]["spread"] == [2, 2]
    assert shown["rankings"] == [dict(protocol_version=1, kind="physical", current=True, run_ids=[rid])]
    assert guest.get(f"{API}/assets/{asset}").status_code == 200
    assert guest.get(C + "/10").json()["best_percent"] == pytest.approx(36.36, abs=0.01)


@pytest.mark.parametrize("pairs", [[], [[1]], [[1, None]], [[-1, 2]], [[1, "2"]], [[1, 2, 3]]])
def test_invalid_series_are_rejected(maker, pairs):
    assert post_run(maker, "11", pairs=pairs, evidence_ids=[]).status_code == 422


def test_zero_baseline_and_decibels_have_no_percentage(maker):
    assert post_run(maker, "12", pairs=[[0, 0]] * 3).json()["percent"] is None
    noise = post_run(maker, "6", pairs=[[60, 54]] * 3).json()     # The noisy fan, dB
    assert noise["percent"] is None and noise["improvement"] == 6


def test_unranked_without_evidence_enough_pairs_or_physical_class(maker, reviewer, guest):
    runs = dict(no_evidence=post_run(maker, "13", evidence_ids=[]), few=post_run(maker, "13", pairs=GOLDEN[:2]),
                cartoon=post_run(maker, "13", kind="illustration"), sim=post_run(maker, "13", kind="simulation"),
                real=post_run(maker, "13"))
    ids = {k: r.json()["id"] for k, r in runs.items()}
    for rid in ids.values():
        assert accept(reviewer, rid).status_code == 200
    result = guest.get(C + "/13/runs").json()
    assert {r["id"] for r in result["items"] if r["ranked"]} == {ids["real"], ids["sim"]}
    # Simulation and physical evidence never share a leaderboard.
    assert [(b["kind"], b["run_ids"]) for b in result["rankings"]] == [("physical", [ids["real"]]),
                                                                       ("simulation", [ids["sim"]])]


def test_rejection_needs_a_reason_and_stays_private(maker, reviewer, guest):
    rid = post_run(maker, "14").json()["id"]
    assert accept(reviewer, rid, "reject").status_code == 422
    assert accept(reviewer, rid, "reject", "Flow was not held constant.").json()["state"] == "rejected"
    assert guest.get(C + "/14/runs").json()["items"] == []
    assert maker.get(f"{API}/runs/{rid}").json()["review_note"] == "Flow was not held constant."
    assert guest.get(C + "/14").json()["status"] == "open"


def test_replication_needs_a_different_maker_and_agreement(maker, other, reviewer, guest):
    cid = "15"
    design = maker.post(f"{C}/{cid}/designs", json=dict(title="Rolling grip", approach="nature",
                                                        params=dict(grip="roll"), credits="After a toothpaste key"))
    rev = design.json()["revision_id"]
    original = post_run(maker, cid, revision_id=rev).json()["id"]
    assert post_run(other, cid, revision_id=rev, repeat_of=original).status_code == 422   # not accepted yet
    accept(reviewer, original)
    assert post_run(maker, cid, revision_id=rev, repeat_of=original).status_code == 403   # own repeat
    assert post_run(other, cid, repeat_of=original).status_code == 422                     # different revision
    assert post_run(other, cid, revision_id=rev, repeat_of=original, evidence_ids=[]).status_code == 422

    conflict = post_run(other, cid, revision_id=rev, repeat_of=original, pairs=[[11, 10]] * 3).json()["id"]
    assert accept(reviewer, conflict).json() == dict(id=conflict, state="conflict", challenge_status="testing")
    shown = {r["id"]: r for r in guest.get(f"{C}/{cid}/runs").json()["items"]}
    assert shown[conflict]["agrees"] is False and shown[conflict]["ranked"] is False       # visible, never buried

    agreeing = post_run(other, cid, revision_id=rev, repeat_of=original, pairs=[[12, 8], [11, 7], [10, 6.5]])
    done = accept(reviewer, agreeing.json()["id"]).json()
    assert (done["state"], done["challenge_status"]) == ("accepted", "replicated")
    assert guest.get(API + "/stats").json()["replicated"] >= 1
    board = {r["handle"]: r for r in guest.get(API + "/leaderboard").json()}
    assert board[other.handle]["repeats"] == 2 and board[maker.handle]["results"] == 1
    profile = guest.get(f"{API}/users/{other.handle}").json()
    assert profile["repeats"] == 2 and "email" not in profile

    reopened = reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="reopen", note="Disputed scale."))
    assert reopened.json()["status"] == "testing"


def test_protocol_change_starts_a_separate_ranking(maker, other, reviewer, guest):
    cid = "16"
    old = post_run(maker, cid).json()["id"]
    accept(reviewer, old)
    new_method = dict(metric="Slips per 20 grips", unit="slips", method="Twenty grips with wet hands.")
    assert maker.post(f"{C}/{cid}/protocols", json=new_method).status_code == 403
    assert reviewer.post(f"{C}/{cid}/protocols", json=new_method).json()["version"] == 2
    assert post_run(other, cid, repeat_of=old).status_code == 409      # the method moved on
    new = post_run(other, cid).json()["id"]
    accept(reviewer, new)
    boards = guest.get(f"{C}/{cid}/runs").json()["rankings"]
    assert [(b["protocol_version"], b["current"], b["run_ids"]) for b in boards] == [(2, True, [new]), (1, False, [old])]


def test_designs_have_immutable_numbered_revisions(maker, other, guest):
    cid = "17"
    made = maker.post(f"{C}/{cid}/designs", json=dict(title="Ridged soap", params=dict(ridges=6))).json()
    assert other.post(f"{API}/designs/{made['id']}/revisions", json=dict(params=dict(ridges=9))).status_code == 403
    assert maker.post(f"{API}/designs/{made['id']}/revisions", json=dict(params=dict(ridges=9))).json()["number"] == 2
    fork = other.post(f"{C}/{cid}/designs", json=dict(title="Ridged and oval", parent_id=made["id"], approach="ai"))
    assert fork.status_code == 201
    listed = {d["id"]: d for d in guest.get(f"{C}/{cid}/designs").json()}
    assert [r["params"] for r in listed[made["id"]]["revisions"]] == [dict(ridges=9), dict(ridges=6)]
    assert listed[fork.json()["id"]]["parent"] == made["id"]
    assert other.post(f"{C}/18/designs", json=dict(title="Wrong place", parent_id=made["id"])).status_code == 422


def test_uploads_are_checked_by_content(maker, other):
    def send(name, data, mime="image/png"):
        return maker.post(API + "/assets", files={"file": (name, data, mime)})
    assert send("notes.png", b"<script>alert(1)</script>").status_code == 422      # extension and type lie
    assert send("broken.png", b"\x89PNG\r\n\x1a\n" + b"0" * 20).status_code == 422
    assert send("big.png", png() + b"0" * (9 * 2**20)).status_code == 422
    linked = b"glTF" + (2).to_bytes(4, "little") + (60).to_bytes(4, "little") + (24).to_bytes(4, "little") \
        + b'JSON{"buffers":[{"uri":"x.bin"}]}'
    assert send("model.glb", linked, "model/gltf-binary").status_code == 422        # external reference
    mine = evidence(maker)
    assert maker.get(f"{API}/assets/{mine}").status_code == 200
    assert other.get(f"{API}/assets/{mine}").status_code == 404                     # private until approved
    assert post_run(other, "19", evidence_ids=[mine]).status_code == 422            # cannot borrow evidence


def test_my_lab_is_private_and_profiles_are_public_only(maker, guest):
    post_run(maker, "20")
    assert guest.get(API + "/me/lab").status_code == 401
    assert len(maker.get(API + "/me/lab").json()["runs"]) == 1
    assert guest.get(f"{API}/users/{maker.handle}").json()["runs"] == []            # pending work stays private
    assert guest.get(API + "/users/nobody").status_code == 404
