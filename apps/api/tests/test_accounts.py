import re

import pytest
from conftest import API, client, evidence
from fastapi.testclient import TestClient

from lab.main import app

from lab import db, deps, mail, storage

C = API + "/challenges"


def link_token(to: str, kind: str) -> str:
    """The token from the newest email of that kind sent to an address."""
    body = next(m["body"] for m in reversed(mail.outbox) if m["to"] == to and f"/{kind}?token=" in m["body"])
    return re.search(r"token=([\w-]+)", body).group(1)


def test_email_confirmation_gates_contributions_when_required(monkeypatch):
    monkeypatch.setattr(deps, "REQUIRE_VERIFIED", True)
    maker = client("unverified")
    email = f"{maker.handle}@lab.test"
    assert maker.get(API + "/auth/me").json()["verified"] is False
    assert maker.post(f"{C}/42/comments", json=dict(body="Let me in")).status_code == 403
    assert maker.put(f"{C}/42/vote").status_code == 403
    assert maker.get(f"{C}/42").status_code == 200                       # reading is never gated

    assert maker.post(API + "/auth/verify", json=dict(token="nope")).status_code == 410   # a mangled link reads as expired
    first = link_token(email, "verify")
    assert maker.post(API + "/auth/verify/resend").status_code == 204    # a new link replaces the old one
    assert maker.post(API + "/auth/verify", json=dict(token=first)).status_code == 410
    done = maker.post(API + "/auth/verify", json=dict(token=link_token(email, "verify")))
    assert done.status_code == 200 and done.json()["verified"] is True
    assert maker.post(API + "/auth/verify", json=dict(token=link_token(email, "verify"))).status_code == 410   # once
    assert maker.post(f"{C}/42/comments", json=dict(body="Thanks")).status_code == 201


def test_password_reset_is_single_use_ends_sessions_and_reveals_nothing(guest):
    maker = client("forgetful")
    email = f"{maker.handle}@lab.test"
    sent = len(mail.outbox)
    assert guest.post(API + "/auth/reset/request", json=dict(email="nobody@lab.test")).status_code == 204
    assert len(mail.outbox) == sent                                      # same answer, but no email
    assert guest.post(API + "/auth/reset/request", json=dict(email=email.upper())).status_code == 204
    token = link_token(email, "reset")
    assert guest.post(API + "/auth/reset", json=dict(token=token, password="short")).status_code == 422
    assert guest.post(API + "/auth/reset", json=dict(token=token, password="a brand new horse")).status_code == 204
    assert guest.post(API + "/auth/reset", json=dict(token=token, password="another new horse")).status_code == 410
    assert maker.get(API + "/auth/me").json() is None                    # the old session is gone
    assert guest.post(API + "/auth/login", json=dict(email=email, password="correct horse")).status_code == 401
    back = guest.post(API + "/auth/login", json=dict(email=email, password="a brand new horse"))
    assert back.status_code == 200 and back.json()["verified"] is True   # reading the inbox confirmed the address
    assert "token" not in str(db.engine.connect().execute(db.tokens.select()).all())   # nothing left behind


def test_rate_limits_live_in_the_database_and_survive_a_failed_request(monkeypatch, maker):
    monkeypatch.setattr(deps, "TESTING", False)
    post = lambda body: maker.post(f"{C}/43/comments", json=dict(body=body)).status_code
    assert [post(f"Comment {n}") for n in range(5)] == [201] * 5
    blocked = maker.post(f"{C}/43/comments", json=dict(body="One too many"))
    assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) >= 1
    with db.engine.connect() as conn:                                    # a second API process would see the same count
        assert conn.scalar(db.hits.select().where(db.hits.c.key == maker.uid).with_only_columns(db.func.count())) == 5


def test_migrations_are_repeatable_and_refuse_an_unversioned_database(tmp_path, monkeypatch):
    db.migrate()                                                         # already at head: nothing to do
    old = db.create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    db.metadata.create_all(old)                                          # a database from before migrations existed
    monkeypatch.setattr(db, "engine", old)
    with pytest.raises(RuntimeError, match="predates migrations"):
        db.migrate()


class FakeBucket:
    """Stands in for the boto3 client: the two calls storage.py makes."""

    def __init__(self):
        self.files = {}

    def put_object(self, Bucket, Key, Body, ContentType):
        self.files[(Bucket, Key)] = Body

    def get_object(self, Bucket, Key):
        if (Bucket, Key) not in self.files:
            problem = Exception("missing")
            problem.response = {"Error": {"Code": "NoSuchKey"}}
            raise problem
        data = self.files[(Bucket, Key)]
        return {"Body": type("Body", (), {"iter_chunks": lambda self: iter([data])})()}


def test_evidence_can_live_in_a_bucket_instead_of_on_disk(monkeypatch, maker, guest):
    bucket = FakeBucket()
    monkeypatch.setattr(storage, "BUCKET", "lab-evidence")
    monkeypatch.setattr(storage, "_client", bucket)
    aid = evidence(maker)
    assert ("lab-evidence", aid) in bucket.files and not (storage.LOCAL / aid).exists()
    served = maker.get(f"{API}/assets/{aid}")
    assert served.status_code == 200 and served.content[:4] == b"\x89PNG"
    assert guest.get(f"{API}/assets/{aid}").status_code == 404           # still private until the run is accepted
    del bucket.files[("lab-evidence", aid)]
    assert maker.get(f"{API}/assets/{aid}").status_code == 404


def test_evidence_round_trips_through_boto3_and_an_s3_server(monkeypatch, maker, guest):
    """The real client over HTTP against a local S3-compatible server (moto), not a stand-in."""
    boto3 = pytest.importorskip("boto3")
    server = pytest.importorskip("moto.server").ThreadedMotoServer(port=0, verbose=False)
    server.start()
    try:
        host, port = server.get_host_and_port()
        for name, value in dict(AWS_ACCESS_KEY_ID="test", AWS_SECRET_ACCESS_KEY="test", AWS_DEFAULT_REGION="us-east-1",
                                LDL_S3_ENDPOINT=f"http://{host}:{port}").items():
            monkeypatch.setenv(name, value)
        monkeypatch.setattr(storage, "BUCKET", "lab-evidence")
        monkeypatch.setattr(storage, "_client", None)                    # let storage build its own client
        boto3.client("s3", endpoint_url=f"http://{host}:{port}").create_bucket(Bucket="lab-evidence")

        aid = evidence(maker)
        stored = storage.client().get_object(Bucket="lab-evidence", Key=aid)
        assert stored["ContentType"] == "image/png" and not (storage.LOCAL / aid).exists()
        served = maker.get(f"{API}/assets/{aid}")
        assert served.status_code == 200 and served.content[:4] == b"\x89PNG"
        assert served.headers["x-content-type-options"] == "nosniff"
        assert guest.get(f"{API}/assets/{aid}").status_code == 404       # private until its run is accepted
        storage.client().delete_object(Bucket="lab-evidence", Key=aid)
        assert maker.get(f"{API}/assets/{aid}").status_code == 404       # a missing object is a clean 404
    finally:
        server.stop()


def test_registering_someone_elses_address_never_confirms_or_promotes_the_squatter(monkeypatch, guest, request):
    monkeypatch.setattr(deps, "REQUIRE_VERIFIED", True)
    from lab import auth
    monkeypatch.setattr(auth, "REQUIRE_VERIFIED", True)
    monkeypatch.setattr(auth, "ADMIN_EMAIL", "boss@lab.test")
    with db.engine.begin() as conn:                                      # a site that has no admin yet
        admins = list(conn.scalars(db.select(db.users.c.id).where(db.users.c.role == "admin")))
        conn.execute(db.users.update().where(db.users.c.role == "admin").values(role="member"))

    def restore():                                                       # the other tests share this database
        with db.engine.begin() as conn:
            conn.execute(db.users.update().where(db.users.c.role == "admin").values(role="member"))
            conn.execute(db.users.update().where(db.users.c.id.in_(admins)).values(role="admin"))
    request.addfinalizer(restore)
    squatter = TestClient(app)
    made = squatter.post(API + "/auth/signup", json=dict(email="boss@lab.test", handle="squatter", password="correct horse"))
    assert made.status_code == 201 and made.json()["role"] == "member"
    link = link_token("boss@lab.test", "verify")                         # lands in the real owner's inbox

    assert guest.post(API + "/auth/verify", json=dict(token=link)).status_code == 401      # the owner, signed out
    other = client("bystander")
    assert other.post(API + "/auth/verify", json=dict(token=link)).status_code == 403      # or signed in as themselves
    assert squatter.get(API + "/auth/me").json() | dict(bio="") == made.json() | dict(bio="")   # nothing changed

    # The owner takes the account back through their inbox: new password, squatter signed out, role granted to them.
    assert guest.post(API + "/auth/reset/request", json=dict(email="boss@lab.test")).status_code == 204
    reset = link_token("boss@lab.test", "reset")
    assert guest.post(API + "/auth/reset", json=dict(token=reset, password="owner's new horse")).status_code == 204
    assert squatter.get(API + "/auth/me").json() is None
    assert squatter.post(API + "/auth/verify", json=dict(token=link)).status_code == 401
    owner = guest.post(API + "/auth/login", json=dict(email="boss@lab.test", password="owner's new horse")).json()
    assert owner["role"] == "admin" and owner["verified"] is True
    assert guest.post(API + "/auth/verify", json=dict(token=link)).status_code == 410      # the old link died with the reset


def test_addresses_that_would_reach_a_second_mailbox_are_refused(guest):
    for email in ("root,x@evil.test", "x<victim@evil.test>", 'a"b@evil.test', "a;b@evil.test"):
        r = guest.post(API + "/auth/signup", json=dict(email=email, handle="sneaky", password="correct horse"))
        assert r.status_code == 422, email


def test_limiter_ignores_spoofed_addresses_and_never_waits_on_request_connections(monkeypatch, guest):
    monkeypatch.setattr(deps, "TESTING", False)
    wrong = dict(email="nobody@lab.test", password="wrong horse")
    held = [db.engine.connect() for _ in range(15)]                      # every request connection is busy
    try:
        deps.limit("ip:pool-check", "probe", 1, 60)                      # still answers at once
        with pytest.raises(deps.HTTPException):
            deps.limit("ip:pool-check", "probe", 1, 60)
    finally:
        for conn in held:
            conn.close()
    # A made-up X-Forwarded-For on every request does not buy a fresh allowance.
    codes = [guest.post(API + "/auth/login", json=dict(wrong, email=f"n{n}@lab.test"),
                        headers={"x-forwarded-for": f"10.0.0.{n}"}).status_code for n in range(41)]
    assert codes[:40] == [401] * 40 and codes[40] == 429
    with db.engine.begin() as conn:
        conn.execute(db.hits.delete())


def test_digest_mails_unseen_updates_once_to_confirmed_makers_who_can_unsubscribe_in_one_click(guest):
    from lab import digest
    keen, quiet, unconfirmed = client("keen"), client("quiet"), client("unconfirmed")
    with db.engine.begin() as conn:
        conn.execute(db.users.update().where(db.users.c.id.in_([keen.uid, quiet.uid])).values(verified=True))
        conn.execute(db.inbox.update().values(mailed=True))             # other tests' leftovers are not ours
        for who in (keen, quiet, unconfirmed):
            for n in range(2):
                conn.execute(db.inbox.insert().values(user=who.uid, event=f"digest-{n}", text=f"Update {n}", link="/c/1"))
    assert quiet.patch(API + "/auth/me", json=dict(email_updates=False)).json()["email_updates"] is False
    assert quiet.get(API + "/auth/me").json()["bio"] == ""               # a partial update leaves the rest alone

    with db.engine.begin() as conn:
        conn.execute(db.tokens.insert().values(token="stale", user=keen.uid, purpose="reset",
                                               expires=deps.now() - deps.timedelta(days=1)))
    sent = len(mail.outbox)
    assert digest.run() == 1 and len(mail.outbox) == sent + 1            # not the opted-out, not the unconfirmed
    with db.engine.connect() as conn:
        assert conn.scalar(db.select(db.func.count()).select_from(db.tokens).where(db.tokens.c.token == "stale")) == 0
    letter = mail.outbox[-1]
    assert letter["to"] == f"{keen.handle}@lab.test" and letter["subject"].startswith("2 new updates")
    assert "Update 0" in letter["body"] and f"{mail.SITE}/c/1" in letter["body"]
    assert digest.run() == 0                                             # each update is mailed once

    token = re.search(r"/unsubscribe\?token=([\w-]+)", letter["body"]).group(1)
    assert guest.post(API + "/auth/unsubscribe", json=dict(token=token)).status_code == 204   # no sign-in needed
    assert keen.get(API + "/auth/me").json()["email_updates"] is False
    assert guest.post(API + "/auth/unsubscribe", json=dict(token=token)).status_code == 204   # a second click still says done
    assert guest.post(API + "/auth/unsubscribe", json=dict(token="x" * 43)).status_code == 410
    assert guest.post(API + "/auth/reset", json=dict(token=token, password="a brand new horse")).status_code == 410
    with db.engine.begin() as conn:
        conn.execute(db.inbox.insert().values(user=keen.uid, event="digest-later", text="Later", link="/c/1"))
    assert digest.run() == 0


def test_joining_from_a_shared_link_thanks_the_sharer_and_is_counted(reviewer, guest):
    sharer = client("sharer")

    def join(handle, invited_by):
        c = TestClient(app)
        r = c.post(API + "/auth/signup", json=dict(email=f"{handle}@lab.test", handle=handle, password="correct horse",
                                                   invited_by=invited_by))
        assert r.status_code == 201
        return c

    before = reviewer.get(API + "/review/metrics").json()["invited_signups"]
    newcomer = join("brought1", sharer.handle.upper())                   # handles are case-insensitive
    join("brought2", "nobody-by-this-name")                              # an unknown handle is simply ignored
    join("brought3", sharer.handle)                                      # never confirms an address
    assert sharer.get(API + "/me/lab").json()["invited"] == 0            # made-up sign-ups earn no thanks
    assert sharer.get(API + "/me/inbox").json()["items"] == []
    assert newcomer.post(API + "/auth/verify", json=dict(token=link_token("brought1@lab.test", "verify"))).status_code == 200
    assert sharer.get(API + "/me/lab").json()["invited"] == 1
    notes = [n["text"] for n in sharer.get(API + "/me/inbox").json()["items"]]
    assert notes == ["@brought1 joined from your link."]
    assert reviewer.get(API + "/review/metrics").json()["invited_signups"] == before + 1
    board = {m["handle"]: m["score"] for m in guest.get(API + "/leaderboard").json()}
    assert sharer.handle not in board                                    # inviting earns thanks, never credit


def test_digest_keeps_updates_queued_when_the_mail_server_fails(monkeypatch):
    from lab import digest
    maker = client("patient")
    with db.engine.begin() as conn:
        conn.execute(db.users.update().where(db.users.c.id == maker.uid).values(verified=True))
        conn.execute(db.inbox.update().values(mailed=True))
        conn.execute(db.inbox.insert().values(user=maker.uid, event="outage", text="Kept for later", link="/c/1"))
    monkeypatch.setattr(mail, "send", lambda *a: False)                  # the server is down
    assert digest.run() == 0
    monkeypatch.undo()
    assert digest.run() == 1 and "Kept for later" in mail.outbox[-1]["body"]
    monkeypatch.setattr(digest, "TESTING", False)                        # production with no SMTP configured
    monkeypatch.setattr(mail, "SMTP_URL", "")
    assert digest.run() == 0


def test_the_daily_job_forgets_old_addresses_and_ended_sessions():
    from datetime import timedelta

    from sqlalchemy import select

    from lab import digest
    maker = client("sweep")
    with db.engine.begin() as conn:
        for age in (0, 2):
            conn.execute(db.hits.insert().values(key=f"ip:sweep-{age}", action="x", at=deps.now() - timedelta(days=age)))
        conn.execute(db.sessions.insert().values(token="ended", user=maker.uid, expires=deps.now() - timedelta(days=1)))
    digest.run()
    with db.engine.connect() as conn:
        assert list(conn.scalars(select(db.hits.c.key).where(db.hits.c.key.like("ip:sweep-%")))) == ["ip:sweep-0"]
        assert not conn.scalar(select(db.sessions.c.token).where(db.sessions.c.token == "ended"))
    assert maker.get(API + "/auth/me").json()["id"] == maker.uid       # a live session is left alone
