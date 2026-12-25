"""Sign-in through an identity provider, with the provider's own answers stood in for."""
import time
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from lab import auth, mail, oidc
from lab.db import engine, users
from lab.main import app

from conftest import API, client

ISSUER = "https://id.lab.test/realms/lab"


@pytest.fixture(autouse=True)
def provider(monkeypatch):
    for name, value in dict(ISSUER=ISSUER, CLIENT="lab-web", SECRET="s", PROVIDERS=["google"]).items():
        monkeypatch.setattr(oidc, name, value)
    monkeypatch.setitem(oidc._found, ISSUER, dict(
        issuer=ISSUER, authorization_endpoint=ISSUER + "/auth", token_endpoint=ISSUER + "/token",
        end_session_endpoint=ISSUER + "/logout"))


def sign_in(monkeypatch, email="", sub="", browser=None, state=None, start="next=/c/1", **claims):
    """Walk the whole way round and return the browser and where it was sent."""
    browser = browser or TestClient(app)
    out = browser.get(f"{API}/auth/oidc/start?{start}", follow_redirects=False)
    asked = {k: v[0] for k, v in parse_qs(urlsplit(out.headers["location"]).query).items()}
    answer = dict(iss=ISSUER, aud="lab-web", sub=sub or email, email=email, email_verified=True, nonce=asked["nonce"],
                  exp=time.time() + 60) | claims
    monkeypatch.setattr(oidc, "exchange", lambda code, verifier: answer)
    back = browser.get(f"{API}/auth/oidc/callback", params=dict(code="c", state=state or asked["state"]), follow_redirects=False)
    assert back.status_code == 303
    return browser, back.headers["location"].removeprefix(mail.SITE), asked


def test_a_newcomer_picks_a_handle_once_and_returns_to_their_page(monkeypatch):
    c, sent, asked = sign_in(monkeypatch, "Asha.Private@lab.test")
    assert sent == "/welcome?next=%2Fc%2F1" and asked["code_challenge_method"] == "S256"
    me = c.get(API + "/auth/me").json()
    assert me["verified"] and me["handle"].startswith("new-") and "asha" not in me["handle"]     # the address stays private
    vote = c.post(API + "/challenges/1/comments", json=dict(body="Hello there"))
    assert vote.status_code == 403 and "handle" in vote.json()["detail"]
    for bad in ("new-boss", "admin", "a b c"):
        assert c.patch(API + "/auth/me", json=dict(handle=bad)).status_code == 422
    taken = client_handle(monkeypatch)
    assert c.patch(API + "/auth/me", json=dict(handle=taken)).status_code == 409
    assert c.patch(API + "/auth/me", json=dict(handle="Asha_Tests")).json()["handle"] == "asha_tests"
    assert c.patch(API + "/auth/me", json=dict(handle="another")).status_code == 409
    again, sent, _ = sign_in(monkeypatch, "moved@lab.test", sub="Asha.Private@lab.test")       # same person, new address
    assert sent == "/c/1" and again.get(API + "/auth/me").json()["id"] == me["id"]


def client_handle(monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(oidc, "ISSUER", "")
        return client("local").handle


def test_an_existing_account_is_joined_by_its_confirmed_address(monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(oidc, "ISSUER", "")
        squatter = client("squat")                          # typed in someone else's address and never confirmed it
    owner, sent, _ = sign_in(monkeypatch, f"{squatter.handle}@lab.test")
    assert sent == "/c/1" and owner.get(API + "/auth/me").json()["id"] == squatter.uid
    assert squatter.get(API + "/auth/me").json() is None    # and whoever that was is signed out
    _, sent, _ = sign_in(monkeypatch, f"{squatter.handle}@lab.test", sub="somebody-else")
    assert sent == "/login?problem=taken"


def test_the_owner_who_signed_up_before_the_provider_becomes_admin(monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(oidc, "ISSUER", "")
        early = client("early")                             # signed up with a password, never confirmed the address
    with engine.begin() as conn:                            # a site with no admin yet
        admins = list(conn.scalars(select(users.c.id).where(users.c.role == "admin")))
        conn.execute(users.update().where(users.c.id.in_(admins)).values(role="member"))
    try:
        monkeypatch.setattr(auth, "ADMIN_EMAIL", f"{early.handle}@lab.test")
        owner, sent, _ = sign_in(monkeypatch, f"{early.handle}@lab.test")
        me = owner.get(API + "/auth/me").json()
        assert (sent, me["id"], me["handle"], me["role"], me["verified"]) == ("/c/1", early.uid, early.handle, "admin", True)
    finally:
        with engine.begin() as conn:
            conn.execute(users.update().where(users.c.id == early.uid).values(role="member"))
            conn.execute(users.update().where(users.c.id.in_(admins)).values(role="admin"))


@pytest.mark.parametrize("wrong, problem", [
    (dict(email_verified=False), "unverified"), (dict(email_verified="true"), "unverified"), (dict(iss="https://evil.test"), "failed"),
    (dict(aud="other-app"), "failed"), (dict(aud=["lab-web", "other"], azp="other"), "failed"), (dict(nonce="old"), "failed"),
    (dict(exp=time.time() - 600), "failed"), (dict(sub=""), "failed"), (dict(state="forged"), "failed")])
def test_a_wrong_answer_signs_nobody_in(monkeypatch, wrong, problem):
    c, sent, _ = sign_in(monkeypatch, "mallory@lab.test", **wrong)
    if "sub" in wrong:       # the helper fills an empty subject, so say it plainly
        with pytest.raises(oidc.Refused):
            oidc.check(dict(iss=ISSUER, aud="lab-web", sub="", nonce="n", exp=time.time() + 60), "n")
        return
    assert sent == f"/login?problem={problem}" and c.get(API + "/auth/me").json() is None


def test_a_callback_nobody_started_or_a_second_use_is_refused(monkeypatch):
    c, _, asked = sign_in(monkeypatch, "twice@lab.test")
    for browser in (c, TestClient(app)):
        r = browser.get(f"{API}/auth/oidc/callback", params=dict(code="c", state=asked["state"]), follow_redirects=False)
        assert r.headers["location"].endswith("/login?problem=failed")


@pytest.mark.parametrize("wanted", ["https://evil.test", "//evil.test", "/\\evil.test", "/a%0d%0ab"])
def test_only_pages_on_this_site_are_returned_to(monkeypatch, wanted):
    sign_in(monkeypatch, "back@lab.test")
    _, sent, _ = sign_in(monkeypatch, "back@lab.test", start=f"next={wanted}")
    assert sent == "/welcome?next=%2F"


def test_buttons_joining_and_signing_out(monkeypatch):
    c, _, asked = sign_in(monkeypatch, "button@lab.test", start="provider=google")
    assert asked["kc_idp_hint"] == "google"
    assert "kc_idp_hint" not in sign_in(monkeypatch, "button@lab.test", start="provider=unknown")[2]
    assert sign_in(monkeypatch, "button@lab.test", start="join=true")[2]["prompt"] == "create"
    assert c.get(API + "/auth/methods").json() == dict(oidc=True, providers=["google"])
    assert c.post(API + "/auth/logout").json()["next"].startswith(ISSUER + "/logout?client_id=lab-web")


def test_passwords_are_off_while_a_provider_is_on(monkeypatch):
    c, who = TestClient(app), dict(email="x@lab.test", password="correct horse")
    for path, body in (("login", who), ("signup", who | dict(handle="xavier")), ("reset/request", who), ("reset", who | dict(token="t"))):
        assert c.post(f"{API}/auth/{path}", json=body).status_code == 409
    monkeypatch.setattr(oidc, "ISSUER", "")
    assert c.get(API + "/auth/methods").json() == dict(oidc=False, providers=[])
    assert c.get(API + "/auth/oidc/start").status_code == 404
    assert auth.check_password("", "") is False             # an account without a password has no empty one


def test_there_is_time_to_find_the_confirmation_email():
    """The provider waits an hour, so forgetting sooner would fail a new member who did everything right."""
    r = TestClient(app).get(f"{API}/auth/oidc/start", follow_redirects=False)
    assert "Max-Age=3600" in r.headers["set-cookie"]
