import re

import pytest
from conftest import API, client, evidence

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
