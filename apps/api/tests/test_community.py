import pytest
from conftest import API, client, post_run

C = API + "/challenges"


def test_catalogue_seeds_79_with_stable_ids_and_pagination(guest):
    page = guest.get(C).json()
    assert page["total"] >= 80 and len(page["items"]) == 20 and page["next_cursor"] == 20
    assert [i["id"] for i in page["items"][:8]] == ["1", "6", "26", "68", "70", "74", "2", "3"]   # illustrated first, then by number
    assert guest.get(C, params=dict(size=51)).status_code == 422
    assert guest.get(C + "/1").json()["protocol"]["unit"] == "g"
    assert guest.get(C + "/6").json()["protocol"]["scale"] == "interval"   # decibels
    assert guest.get(C, params=dict(q="spoon splash")).json()["items"][0]["id"] == "1"
    assert all(i["category"] == "Bathroom" for i in guest.get(C, params=dict(category="Bathroom")).json()["items"])


def test_votes_are_idempotent_and_need_an_account(maker, other, guest):
    url = C + "/7/vote"
    assert guest.put(url).status_code == 401
    before = guest.get(C + "/7").json()["votes"]
    for c in (maker, maker, other):          # a retried PUT never toggles
        assert c.put(url).json()["voted"] is True
    assert other.get(C + "/7").json()["votes"] == before + 2
    assert maker.get(C + "/7").json()["voted"] is True
    assert maker.delete(url).json() == {"voted": False, "count": before + 1}
    assert maker.delete(url).json()["count"] == before + 1
    assert maker.put(C + "/nope/vote").status_code == 404
    assert guest.get(C, params=dict(sort="votes")).json()["items"][0]["votes"] >= 1


def test_vote_follow_and_save_are_separate(maker):
    assert maker.put(C + "/9/follow").json()["following"] is True
    assert maker.put(C + "/9/save").json()["saved"] is True
    item = maker.get(C + "/9").json()
    assert (item["voted"], item["following"], item["saved"]) == (False, True, True)
    lab = maker.get(API + "/me/lab").json()
    assert [c["id"] for c in lab["saved"]] == ["9"] and lab["voted"] == []


def test_brief_lifecycle_and_privacy(maker, other, guest, reviewer):
    made = maker.post(C, json=dict(title="The spoon splash returns", category="Kitchen",
                                   brief="Water bounces off the ladle.", metric="Water escaped (g)"))
    assert made.status_code == 201
    cid = made.json()["id"]
    assert made.json()["duplicates"][0]["id"] == "1"        # similar challenges offered before posting
    for stranger in (guest, other):                         # drafts are private
        assert stranger.get(f"{C}/{cid}").status_code == 404
    assert other.patch(f"{C}/{cid}", json=dict(title="Mine now", category="Home", brief="x")).status_code == 404
    assert maker.post(f"{C}/{cid}/submit").json()["status"] == "submitted"
    assert maker.post(f"{C}/{cid}/submit").status_code == 409
    assert maker.post(f"{API}/review/challenges/{cid}", json=dict(action="publish")).status_code == 403

    back = reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="request_changes", note="Add a method."))
    assert back.json()["status"] == "draft"
    assert maker.get(f"{C}/{cid}").json()["review_note"] == "Add a method."
    maker.post(f"{C}/{cid}/submit")
    assert cid in [b["id"] for b in reviewer.get(API + "/review/queue").json()["briefs"]]
    assert reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="publish")).json()["status"] == "open"

    live = guest.get(f"{C}/{cid}").json()
    assert live["status"] == "open" and live["protocol"]["version"] == 1 and live["author_handle"] == maker.handle
    assert maker.put(f"{C}/{cid}/vote").status_code == 403   # no self-votes on member briefs
    assert other.put(f"{C}/{cid}/vote").json()["count"] == 1
    assert any("is live" in i["text"] for i in maker.get(API + "/me/inbox").json()["items"])


def test_brief_without_a_metric_asks_for_help(maker, reviewer):
    cid = maker.post(C, json=dict(title="Lunchbox leaks in my bag", category="Other", brief="Curry everywhere.")
                     ).json()["id"]
    maker.post(f"{C}/{cid}/submit")
    url = f"{API}/review/challenges/{cid}"
    assert reviewer.post(url, json=dict(action="publish")).status_code == 422
    assert reviewer.post(url, json=dict(action="publish", metric="Leak (g)", method="Shake for 10 s.")).status_code == 200


def test_threads_edits_tombstones_and_helpful(maker, other, guest):
    url = C + "/3/comments"
    assert guest.post(url, json=dict(body="hi")).status_code == 401
    assert maker.post(url, json=dict(body="   ")).status_code == 422
    assert maker.post(url, json=dict(body="x" * 2001)).status_code == 422
    top = maker.post(url, json=dict(body="Try a steeper visor.")).json()["id"]
    reply = other.post(url, json=dict(body="How steep?", parent_id=top)).json()["id"]
    assert maker.post(url, json=dict(body="deeper", parent_id=reply)).status_code == 422   # one reply level
    assert maker.post(url, json=dict(body="wrong run", run_id="nope")).status_code == 422

    assert other.patch(f"{API}/comments/{top}", json=dict(body="hijack")).status_code == 403
    assert maker.patch(f"{API}/comments/{top}", json=dict(body="Try a 40° visor.")).json()["edited"] is True
    assert maker.put(f"{API}/comments/{top}/helpful").status_code == 403
    for _ in range(2):
        assert other.put(f"{API}/comments/{top}/helpful").json()["helpful"] == 1
    assert guest.get(C + "/3").json()["votes"] == 0          # helpful reactions are not challenge votes
    assert any("commented" in i["text"] for i in maker.get(API + "/me/inbox").json()["items"])   # reply notifies

    assert maker.delete(f"{API}/comments/{top}").status_code == 204
    thread = {c["id"]: c for c in guest.get(url).json()}
    assert {k: c["state"] for k, c in thread.items()} == {top: "deleted", reply: "visible"}
    assert thread[top]["body"] == "" and guest.get(C + "/3").json()["comments"] == 1


def test_reports_hide_comments_without_deleting_replies(maker, other, guest, reviewer):
    url = C + "/4/comments"
    bad = maker.post(url, json=dict(body="Buy my course")).json()["id"]
    reply = other.post(url, json=dict(body="This is spam", parent_id=bad)).json()["id"]
    lone = maker.post(url, json=dict(body="More spam")).json()["id"]
    for target in (bad, lone):
        assert other.post(API + "/reports", json=dict(kind="comment", target=target, reason="Advertising")
                          ).status_code == 201
    queue = reviewer.get(API + "/review/queue").json()["reports"]
    mine = [r for r in queue if r["target"] in (bad, lone)]
    assert len(mine) == 2 and maker.get(API + "/review/queue").status_code == 403
    for r in mine:
        assert reviewer.post(f"{API}/review/reports/{r['id']}", json=dict(action="uphold", note="Spam")
                             ).json()["state"] == "upheld"
    thread = {c["id"]: c for c in guest.get(url).json()}
    assert lone not in thread and thread[bad]["body"] == "" and thread[reply]["body"] == "This is spam"
    assert guest.get(C + "/4").json()["comments"] == 1
    reviewer.post(f"{API}/review/comments/{lone}/restore")
    assert "overturned" in {m["state"] for m in maker.get(API + "/me/removals").json() if m["excerpt"] == "More spam"}
    assert lone in {c["id"] for c in guest.get(url).json()}
    assert any(a["action"] == "report.upheld" for a in reviewer.get(API + "/review/audit").json())


def test_one_pinned_clarification_per_challenge(maker, reviewer, guest):
    url = C + "/5/comments"
    first, second = (maker.post(url, json=dict(body=b)).json()["id"] for b in ("Use cold water.", "Fix the pressure."))
    assert maker.put(f"{API}/comments/{first}/pin").status_code == 403
    reviewer.put(f"{API}/comments/{first}/pin")
    reviewer.put(f"{API}/comments/{second}/pin")
    assert [c["id"] for c in guest.get(url).json() if c["pinned"]] == [second]


def test_accounts_sessions_and_csrf(guest):
    c = client("ada")
    assert c.get(API + "/auth/me").json()["handle"] == c.handle
    dupe = guest.post(API + "/auth/signup", json=dict(email="x@lab.test", handle=c.handle, password="correct horse"))
    assert dupe.status_code == 409
    assert guest.post(API + "/auth/signup", json=dict(email="y@lab.test", handle="ok_name", password="short")
                      ).status_code == 422
    assert guest.post(API + "/auth/login", json=dict(email=f"{c.handle}@lab.test", password="wrong horse")
                      ).status_code == 401
    assert guest.post(API + "/auth/login", json=dict(email=f"{c.handle}@lab.test", password="correct horse")
                      ).json()["handle"] == c.handle
    assert c.put(C + "/8/vote", headers={"Origin": "https://evil.example"}).status_code == 403
    assert c.put(C + "/8/vote", headers={"Origin": "http://localhost:3000"}).status_code == 200
    c.post(API + "/auth/logout")
    assert c.get(API + "/auth/me").json() is None and c.put(C + "/8/vote").status_code == 401


def test_admin_assigns_roles_and_suspends(admin, maker):
    assert maker.get(API + "/review/users").status_code == 403
    assert admin.patch(f"{API}/review/users/{maker.uid}", json=dict(status="suspended")).status_code == 200
    assert maker.get(API + "/auth/me").json() is None        # suspension ends the session
    assert maker.put(C + "/8/vote").status_code == 401


def test_events_are_deduplicated_and_feed_review_metrics(maker, guest, reviewer):
    event = dict(name="brief_opened", challenge="40", visitor="anon-visitor-1")
    for _ in range(3):
        assert guest.post(API + "/events", json=event).status_code == 204
    assert maker.post(API + "/events", json=dict(event, name="test_started")).status_code == 204
    assert guest.post(API + "/events", json=dict(event, name="password_typed")).status_code == 422
    for name in ("home_opened", "home_changed", "home_changed_fast"):
        assert guest.post(API + "/events", json=dict(event, name=name)).status_code == 204
    assert maker.get(API + "/review/metrics").status_code == 403
    numbers = reviewer.get(API + "/review/metrics").json()
    assert numbers["brief_opened"] >= 1 and numbers["test_started"] >= 1 and numbers["brief_to_test"] is not None
    assert numbers["activation"] == 100 and numbers["replay"] == 0 and numbers["dare_edits"] is None
    again = reviewer.get(API + "/review/metrics").json()
    guest.post(API + "/events", json=event)
    assert reviewer.get(API + "/review/metrics").json()["brief_opened"] == again["brief_opened"]


def test_activity_only_lists_reviewed_runs(guest):
    for row in guest.get(API + "/activity").json():
        assert set(row) >= {"challenge_title", "performer", "improvement"} and "notes" not in row


def test_archiving_an_unpublished_brief_keeps_it_private(maker, guest, reviewer):
    cid = maker.post(C, json=dict(title="Something that should not be public", category="Other",
                                  brief="Reviewer will archive this.")).json()["id"]
    maker.post(f"{C}/{cid}/submit")
    done = reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="archive", note="Not a lab problem."))
    assert done.json()["status"] == "archived"
    assert guest.get(f"{C}/{cid}").status_code == 404
    assert maker.get(f"{C}/{cid}").json()["review_note"] == "Not a lab problem."      # the author still sees why


def test_a_reported_challenge_is_taken_down_and_every_decision_notifies(maker, other, guest, reviewer):
    cid = maker.post(C, json=dict(title="Sticky jar lids forever", category="Kitchen", brief="Honey glues the lid.",
                                  metric="Opening force (N)")).json()["id"]
    notes = lambda: [i["text"] for i in maker.get(API + "/me/inbox").json()["items"] if "Changes requested" in i["text"]]
    for _ in range(2):                                      # the second request must not be swallowed as a duplicate
        maker.post(f"{C}/{cid}/submit")
        reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="request_changes", note="Say which jar."))
    assert len(notes()) == 2
    maker.post(f"{C}/{cid}/submit")
    reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="publish", direction="higher"))
    assert guest.get(f"{C}/{cid}").json()["protocol"]["direction"] == "higher"

    report = other.post(API + "/reports", json=dict(kind="challenge", target=cid, reason="This is an advert."))
    reviewer.post(f"{API}/review/reports/{report.json()['receipt']}", json=dict(action="uphold", note="Advertising."))
    assert guest.get(f"{C}/{cid}").status_code == 404       # archived by takedown: gone for the public
    assert maker.get(f"{C}/{cid}").json()["status"] == "archived"


def test_hidden_comments_are_frozen_and_suspension_signs_out(maker, other, reviewer, admin):
    comment = maker.post(f"{C}/41/comments", json=dict(body="Buy my miracle sponge")).json()["id"]
    report = other.post(API + "/reports", json=dict(kind="comment", target=comment, reason="Advertising."))
    reviewer.post(f"{API}/review/reports/{report.json()['receipt']}", json=dict(action="uphold", note="Spam."))
    assert maker.patch(f"{API}/comments/{comment}", json=dict(body="Nothing to see")).status_code == 403
    assert maker.delete(f"{API}/comments/{comment}").status_code == 403

    assert admin.patch(f"{API}/review/users/{maker.uid}", json=dict(status="suspended")).status_code == 200
    admin.patch(f"{API}/review/users/{maker.uid}", json=dict(status="active"))
    assert maker.get(API + "/auth/me").json() is None       # the old session did not come back


def test_sign_in_attempts_are_throttled(monkeypatch, maker):
    from lab import deps
    monkeypatch.setattr(deps, "TESTING", False)
    attempt = lambda: maker.post(API + "/auth/login", json=dict(email="nobody-here@lab.test", password="wrong horse"))
    assert [attempt().status_code for _ in range(10)] == [401] * 10
    assert attempt().status_code == 429


def test_sponsor_is_an_admin_only_disclosed_label_that_never_touches_ranking(admin, reviewer, guest):
    before = guest.get(f"{C}/44").json()
    assert before["sponsor"] == "" and before["sponsor_url"] == ""
    body = dict(name="Acme Kitchenware", url="https://acme.example/lab")
    assert reviewer.put(f"{API}/review/challenges/44/sponsor", json=body).status_code == 403
    assert admin.put(f"{API}/review/challenges/44/sponsor", json=dict(body, url="javascript:alert(1)")).status_code == 422
    assert admin.put(f"{API}/review/challenges/44/sponsor", json=body).status_code == 200
    after = guest.get(f"{C}/44").json()
    assert (after["sponsor"], after["sponsor_url"]) == ("Acme Kitchenware", "https://acme.example/lab")
    assert {k: v for k, v in after.items() if "sponsor" not in k} == {k: v for k, v in before.items() if "sponsor" not in k}
    assert admin.put(f"{API}/review/challenges/44/sponsor", json=dict(name="")).status_code == 200
    assert guest.get(f"{C}/44").json()["sponsor_url"] == ""


def test_a_duplicate_is_merged_and_can_be_brought_back(maker, other, guest, reviewer):
    def brief(title):
        cid = maker.post(C, json=dict(title=title, category="Other", brief="Both say the same.", metric="Time (s)")).json()["id"]
        maker.post(f"{C}/{cid}/submit")
        return cid
    decide = lambda cid, **data: reviewer.post(f"{API}/review/challenges/{cid}", json=data)
    keep, copy, waiting = brief("Wobbly umbrella stand"), brief("Umbrella stand wobbles"), brief("Umbrella stand is wobbly")
    decide(keep, action="publish"), decide(copy, action="publish")
    for flag in ("vote", "follow"):
        other.put(f"{C}/{copy}/{flag}")
    queued = next(b for b in reviewer.get(API + "/review/queue").json()["briefs"] if b["id"] == waiting)
    assert {keep, copy} <= {s["id"] for s in queued["similar"]}
    assert maker.post(f"{API}/review/challenges/{copy}", json=dict(action="merge", into=keep)).status_code == 403
    assert decide(copy, action="merge", into=copy).status_code == 422
    assert decide(copy, action="merge", into=waiting).status_code == 404           # the survivor must be public

    assert decide(copy, action="merge", into=keep).json()["status"] == "archived"
    old, new = guest.get(f"{C}/{copy}").json(), other.get(f"{C}/{keep}").json()
    assert old["merged"] == dict(id=keep, title="Wobbly umbrella stand") and old["votes"] == 1
    assert new["following"] and new["votes"] == 0                                  # followers move, votes do not
    notice = next(i for i in maker.get(API + "/me/inbox").json()["items"] if "was merged into" in i["text"])
    assert notice["link"] == f"/c/{keep}"
    assert decide(copy, action="merge", into=keep).status_code == 409
    assert decide(copy, action="reopen").json()["status"] == "testing"
    assert guest.get(f"{C}/{copy}").json()["merged"] is None

    # A brief that was never published has no test method, so reopening returns it to the queue.
    decide(waiting, action="merge", into=keep)
    assert guest.get(f"{C}/{waiting}").status_code == 404
    assert decide(waiting, action="reopen").json()["status"] == "submitted"
    assert guest.get(f"{C}/{waiting}").status_code == 404


def test_a_maker_is_told_why_work_was_removed_and_can_appeal_once(maker, other, guest, reviewer, admin):
    def remove(kind, target):
        rid = other.post(API + "/reports", json=dict(kind=kind, target=target, reason="Looks like an advert.")).json()["receipt"]
        reviewer.post(f"{API}/review/reports/{rid}", json=dict(action="uphold", note=f"Advertising, {rid[:6]}."))
        return rid
    url = C + "/5/comments"
    said = maker.post(url, json=dict(body="I built this rack and sell plans for it")).json()["id"]
    first, again = remove("comment", said), remove("comment", said)
    mine = maker.get(API + "/me/removals").json()
    assert [m["id"] for m in mine if m["id"] in (first, again)] == [first]          # one removal, one appeal
    row = next(m for m in mine if m["id"] == first)
    assert "sell plans" in row["excerpt"] and "Advertising" in row["resolution"]
    assert not {"reporter", "reporter_handle", "resolver"} & set(row)
    assert any("You can appeal" in i["text"] for i in maker.get(API + "/me/inbox").json()["items"])

    send = lambda c, rid: c.post(f"{API}/me/removals/{rid}/appeal", json=dict(reason="The plans are free, look again."))
    assert send(other, first).status_code == 409 and send(maker, first).status_code == 200
    assert send(maker, first).status_code == 409
    decide = lambda c, rid, action: c.post(f"{API}/review/appeals/{rid}", json=dict(action=action, note="Fair point."))
    assert decide(reviewer, first, "restore").status_code == 403                    # an admin decides, not the desk
    assert reviewer.get(API + "/review/queue").json()["appeals"] == []
    listed = next(a for a in admin.get(API + "/review/queue").json()["appeals"] if a["id"] == first)
    assert listed["appeal"].startswith("The plans") and listed["resolver_handle"]
    assert decide(admin, first, "restore").json()["state"] == "overturned"
    assert said in {c["id"] for c in guest.get(url).json()}
    assert decide(admin, first, "keep").status_code == 404

    second = remove("comment", said)                                                # a new decision has its own appeal
    send(maker, second), decide(admin, second, "keep")
    assert said not in {c["id"] for c in guest.get(url).json()} and send(maker, second).status_code == 409

    cid = maker.post(C, json=dict(title="Squeaky hinge chorus", category="Home", brief="It sings.", metric="Noise (dB)")).json()["id"]
    maker.post(f"{C}/{cid}/submit"), reviewer.post(f"{API}/review/challenges/{cid}", json=dict(action="publish"))
    gone = remove("challenge", cid)
    assert guest.get(f"{C}/{cid}").status_code == 404
    send(maker, gone), decide(admin, gone, "restore")
    assert guest.get(f"{C}/{cid}").json()["status"] == "open"


def test_a_restored_run_is_checked_again(maker, other, guest, reviewer, admin):
    rid = post_run(maker, "46").json()["id"]
    reviewer.post(f"{API}/review/runs/{rid}", json=dict(action="accept"))
    report = other.post(API + "/reports", json=dict(kind="run", target=rid, reason="Stolen photo.")).json()["receipt"]
    reviewer.post(f"{API}/review/reports/{report}", json=dict(action="uphold", note="Not your photo."))
    assert guest.get(C + "/46").json()["status"] == "open"
    maker.post(f"{API}/me/removals/{report}/appeal", json=dict(reason="It is my own photo, honestly."))
    admin.post(f"{API}/review/appeals/{report}", json=dict(action="restore", note="It checks out."))
    assert rid in {r["id"] for r in reviewer.get(API + "/review/queue").json()["runs"]}
    reviewer.post(f"{API}/review/runs/{rid}", json=dict(action="accept"))
    assert guest.get(C + "/46").json()["status"] == "testing"


def test_short_words_count_when_looking_for_duplicates(guest):
    close = guest.get(C + "/similar?title=A cup that will not tip over").json()
    assert "68" in [c["id"] for c in close]
    assert guest.get(C + "/similar?title=How can you stop this").json() == []


def test_the_board_can_list_only_what_has_a_model(guest):
    page = guest.get(C + "?playable=true&size=50").json()
    assert page["total"] == len(page["items"]) and all(c["playable"] for c in page["items"])
    assert {"5", "10", "14", "17", "25", "38", "42", "50", "57", "68", "71", "74", "80"} <= {c["id"] for c in page["items"]}
    assert all(guest.get(f"{C}/{c['id']}").json()["model"] for c in page["items"] if c["id"] != "10")   # water to watch, not to score
    plane = guest.get(f"{C}/70").json()
    assert not plane["playable"] and plane["min_pairs"] == 5
