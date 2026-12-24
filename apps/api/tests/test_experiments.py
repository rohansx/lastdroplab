import shutil
import subprocess

import pytest
from conftest import API, GOLDEN, client, evidence, png, post_run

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
    third = client("third")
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

    assert post_run(other, cid, revision_id=rev, repeat_of=original).status_code == 409     # one repeat per maker
    assert post_run(third, cid, revision_id=rev, repeat_of=conflict).status_code == 422     # not a repeat of a repeat
    assert post_run(third, cid, revision_id=rev, repeat_of=original, pairs=[[12, 8]]).status_code == 422
    assert post_run(third, cid, revision_id=rev, repeat_of=original, kind="illustration").status_code == 422
    agreeing = post_run(third, cid, revision_id=rev, repeat_of=original, pairs=[[12, 8], [11, 7], [10, 6.5]])
    done = accept(reviewer, agreeing.json()["id"]).json()
    assert (done["state"], done["challenge_status"]) == ("accepted", "replicated")
    assert guest.get(API + "/stats").json()["replicated"] >= 1
    board = {r["handle"]: r for r in guest.get(API + "/leaderboard").json()}
    assert board[other.handle]["repeats"] == 1 and board[third.handle]["repeats"] == 1 and board[maker.handle]["results"] == 1
    profile = guest.get(f"{API}/users/{other.handle}").json()
    assert profile["repeats"] == 1 and "email" not in profile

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


def test_followers_hear_about_a_run_when_it_is_accepted_not_before(maker, other, reviewer):
    cid = "21"
    other.put(f"{C}/{cid}/follow")
    inbox = lambda: [i["text"] for i in other.get(API + "/me/inbox").json()["items"]]
    rid = post_run(maker, cid).json()["id"]
    assert inbox() == []                                    # still private, so nothing to open yet
    accept(reviewer, rid)
    assert len(inbox()) == 1 and "new result" in inbox()[0]


def test_withdrawing_a_run_takes_its_repeats_and_the_replicated_badge_with_it(maker, other, reviewer, guest):
    cid = "22"
    rev = maker.post(f"{C}/{cid}/designs", json=dict(title="Wider funnel")).json()["revision_id"]
    original = post_run(maker, cid, revision_id=rev).json()["id"]
    accept(reviewer, original)
    repeat = post_run(other, cid, revision_id=rev, repeat_of=original).json()["id"]
    assert accept(reviewer, repeat).json()["challenge_status"] == "replicated"
    assert round(guest.get(f"{C}/{cid}").json()["best_percent"], 1) == 36.4
    finding = next(f for f in guest.get(API + "/findings").json() if f["challenge"] == cid)
    assert (finding["design"], finding["performer"], finding["repeated_by"]) == ("Wider funnel", maker.handle, [other.handle])
    assert finding["improvement"] == 4 and round(finding["percent"], 1) == 36.4
    assert guest.get(API + "/findings", params=dict(challenge=cid)).json() == [finding]
    assert guest.get(API + "/findings", params=dict(challenge="23")).json() == []          # not confirmed: nothing to claim

    report = guest_report = client("reporter").post(API + "/reports", json=dict(
        kind="run", target=original, reason="The photo shows a different kitchen."))
    assert report.status_code == 201, report.text
    assert reviewer.post(f"{API}/review/reports/{guest_report.json()['receipt']}",
                         json=dict(action="uphold", note="Evidence did not match.")).status_code == 200
    assert guest.get(f"{C}/{cid}").json()["status"] == "open"
    assert guest.get(f"{C}/{cid}").json()["best_percent"] is None
    assert guest.get(f"{C}/{cid}/runs").json()["items"] == []
    assert all(f["challenge"] != cid for f in guest.get(API + "/findings").json())   # a withdrawn finding is gone


def test_a_run_against_an_outdated_method_is_refused(maker, reviewer):
    cid = "23"
    seen = maker.get(f"{C}/{cid}").json()["protocol"]
    made = reviewer.post(f"{C}/{cid}/protocols", json=dict(metric="Drips", unit="ml", method="Catch them in a cup."))
    assert made.status_code == 201
    assert post_run(maker, cid, protocol_id=seen["id"]).status_code == 409
    assert post_run(maker, cid, protocol_id=made.json()["id"]).status_code == 201


def test_headline_ignores_runs_that_cannot_be_ranked(maker, reviewer, guest):
    cid = "25"
    accept(reviewer, post_run(maker, cid, pairs=[[10, 1]]).json()["id"])            # one pair: accepted, not ranked
    accept(reviewer, post_run(maker, cid, evidence_ids=[]).json()["id"])            # no evidence: not ranked
    assert guest.get(f"{C}/{cid}").json()["best_percent"] is None


def test_lookalike_and_oversized_uploads_are_refused(maker):
    heic = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64
    assert maker.post(API + "/assets", files={"file": ("photo.mp4", heic, "video/mp4")}).status_code == 422
    escaped = b'{"buffers":[{"\\u0075ri":"https://example.test/x.bin"}]}'
    glb = b"glTF" + (2).to_bytes(4, "little") + (20 + len(escaped)).to_bytes(4, "little") \
        + len(escaped).to_bytes(4, "little") + b"JSON" + escaped
    assert maker.post(API + "/assets", files={"file": ("m.glb", glb, "model/gltf-binary")}).status_code == 422
    big = maker.post(API + "/runs", content=b"x" * (2**20 + 1), headers={"content-type": "application/json"})
    assert big.status_code == 413


def test_posting_the_same_run_twice_returns_the_first(maker):
    files = [evidence(maker)]
    first = post_run(maker, "26", evidence_ids=files).json()["id"]
    assert post_run(maker, "26", evidence_ids=files).json()["id"] == first          # the response was lost; retry
    assert post_run(maker, "26", evidence_ids=files, pairs=[[9, 9]]).status_code == 422   # not a way to reuse files


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="video evidence needs ffmpeg on the server")
def test_video_evidence_loses_its_location_metadata(maker, tmp_path):
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=32x32:d=0.2", "-c:v", "mpeg4",
                    "-metadata", "location=+51.5007-000.1246/", "-metadata", "title=Home kitchen", str(clip)], check=True)
    assert b"Home kitchen" in clip.read_bytes()
    made = maker.post(API + "/assets", files={"file": ("clip.mp4", clip.read_bytes(), "video/mp4")})
    assert made.status_code == 201, made.text
    stored = maker.get(f"{API}/assets/{made.json()['id']}").content
    assert stored[4:8] == b"ftyp" and b"Home kitchen" not in stored and b"+51.5007" not in stored


def test_a_design_respects_the_licence_of_its_source(maker, other, guest):
    make = lambda c, **data: c.post(f"{C}/40/designs", json=dict(dict(title="Licensed idea"), **data))
    assert make(maker, licence="WTFPL").status_code == 422
    quiet, share, closed = (make(maker, licence=x).json()["id"] for x in ("", "CC BY-SA 4.0", "All rights reserved"))
    listed = {d["id"]: d["licence"] for d in guest.get(f"{C}/40/designs").json()}
    assert (listed[quiet], listed[share]) == ("", "CC BY-SA 4.0")
    assert make(other, parent_id=quiet).status_code == 201
    assert make(other, parent_id=share, licence="CC BY 4.0").status_code == 422
    assert make(other, parent_id=share, licence="CC BY-SA 4.0").status_code == 201
    assert make(other, parent_id=closed).status_code == 403
    assert make(maker, parent_id=closed).status_code == 201                        # it is their own
