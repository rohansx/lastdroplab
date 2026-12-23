import io
import os
import tempfile
from pathlib import Path

import pytest

_dir = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL", "sqlite:///" + str(Path(_dir.name) / "test.db"))
os.environ.update(LDL_TESTING="1", LDL_ADMIN_EMAIL="host@lab.test", LDL_ASSET_DIR=str(Path(_dir.name) / "assets"))

from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

from lab.main import app  # noqa: E402

API = "/api/v1"
GOLDEN = [[12, 7], [10, 8], [11, 6]]
_count = iter(range(10_000))


@pytest.fixture(scope="session", autouse=True)
def started():
    with TestClient(app):
        yield


def client(handle=None):
    """A separate browser. With a handle it is signed in as a fresh member."""
    c = TestClient(app)
    if handle:
        handle = f"{handle}{next(_count)}"
        r = c.post(API + "/auth/signup", json=dict(email=f"{handle}@lab.test", handle=handle,
                                                   password="correct horse"))
        assert r.status_code == 201, r.text
        c.handle, c.uid = handle, r.json()["id"]
    return c


@pytest.fixture(scope="session")
def admin(started):
    c = TestClient(app)
    r = c.post(API + "/auth/signup", json=dict(email="host@lab.test", handle="host", password="correct horse"))
    assert r.json()["role"] == "admin"
    return c


@pytest.fixture(scope="session")
def reviewer(admin):
    c = client("rev")
    assert admin.patch(f"{API}/review/users/{c.uid}", json=dict(role="reviewer")).status_code == 200
    return c


@pytest.fixture
def maker():
    return client("maker")


@pytest.fixture
def other():
    return client("other")


@pytest.fixture
def guest():
    return client()


def png():
    out = io.BytesIO()
    Image.new("RGB", (4, 4), "orange").save(out, "PNG")
    return out.getvalue()


def evidence(c):
    r = c.post(API + "/assets", files={"file": ("towel.png", png(), "image/png")})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def post_run(c, cid, pairs=GOLDEN, **extra):
    body = dict(challenge_id=cid, pairs=pairs, notes="Tilted the spoon to 18 degrees.", **extra)
    if "evidence_ids" not in body:
        body["evidence_ids"] = [evidence(c)]
    return c.post(API + "/runs", json=body)
