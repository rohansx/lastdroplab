"""Sign-in through an OpenID Connect provider such as Keycloak, instead of passwords kept here.

Off unless LDL_OIDC_ISSUER, LDL_OIDC_CLIENT_ID and LDL_OIDC_CLIENT_SECRET are set. The provider proves who someone is;
handles, roles, suspensions and sessions stay ours.
"""
import base64
import hmac
import json
import logging
import os
import time
from hashlib import sha256
from secrets import token_hex, token_urlsafe
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from . import auth, mail
from .db import sessions, users
from .deps import Db, Row, client, limit

logger = logging.getLogger("lab.oidc")
router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
ISSUER = os.getenv("LDL_OIDC_ISSUER", "").rstrip("/")
CLIENT, SECRET = os.getenv("LDL_OIDC_CLIENT_ID", ""), os.getenv("LDL_OIDC_CLIENT_SECRET", "")
# Buttons that go straight to one provider, e.g. "google,github". Each must be set up at the issuer under that name.
PROVIDERS = [p.strip() for p in os.getenv("LDL_OIDC_PROVIDERS", "").split(",") if p.strip()]
FLOW = "ldl_oidc"                 # what this browser started; an hour, like the provider, and one use
PATH = "/api/v1/auth/oidc"
CALLBACK = f"{mail.SITE}{PATH}/callback"
_found: dict[str, Row] = {}


class Refused(Exception):
    """A sign-in that must not go through. The code picks the sentence the sign-in page shows."""


def endpoints() -> Row:
    if ISSUER not in _found:
        answer = httpx.get(ISSUER + "/.well-known/openid-configuration", timeout=10).raise_for_status().json()
        if answer["issuer"] != ISSUER:
            raise Refused("failed")
        _found[ISSUER] = answer
    return _found[ISSUER]


def exchange(code: str, verifier: str) -> Row:
    """Swap the code for the ID token's claims. The token comes straight from the issuer over TLS, in answer to our own
    secret, so its signature need not be checked again (OpenID Connect Core 3.1.3.7, point 6)."""
    answer = httpx.post(endpoints()["token_endpoint"], timeout=10, auth=(CLIENT, SECRET), data=dict(
        grant_type="authorization_code", code=code, redirect_uri=CALLBACK, code_verifier=verifier))
    body = answer.raise_for_status().json()["id_token"].split(".")[1]
    return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))


def check(claims: Row, nonce: str) -> None:
    audience = claims.get("aud")
    if (claims.get("iss") != ISSUER or CLIENT not in (audience if isinstance(audience, list) else [audience])
            or claims.get("azp", CLIENT) != CLIENT or not claims.get("sub")
            or not hmac.compare_digest(str(claims.get("nonce")), nonce) or claims.get("exp", 0) < time.time() - 60):
        raise Refused("failed")
    if claims.get("email_verified") is not True or not claims.get("email"):
        raise Refused("unverified")


def account(conn: Db, claims: Row, invited_by: str) -> Row:
    """The member these claims belong to: known already, matched by a confirmed address, or new."""
    sub, email = f"{ISSUER}|{claims['sub']}", claims["email"].lower()
    user = conn.execute(select(users).where(users.c.oidc_sub == sub)).mappings().first()
    if user:
        return dict(user)
    user = conn.execute(select(users).where(users.c.email == email)).mappings().first()
    if user:
        if user["oidc_sub"]:       # the address moved to another person at the provider; never hand the account over
            raise Refused("taken")
        # They have proved the address is theirs. If it was never confirmed here, whoever typed it in may be someone else.
        if not user["verified"]:
            conn.execute(sessions.delete().where(sessions.c.user == user["id"]))
        return auth.confirm(conn, dict(user), oidc_sub=sub, pw="")
    inviter = invited_by and conn.scalar(select(users.c.id).where(
        users.c.handle == invited_by.lower(), users.c.status == "active"))
    try:       # a handle is public, so it is never made from their name or address: they pick one next
        uid = conn.execute(users.insert().values(email=email, handle=auth.UNNAMED + token_hex(4), pw="", oidc_sub=sub,
                                                 invited_by=inviter or None)).inserted_primary_key[0]
    except IntegrityError:         # the same person, twice at once
        raise Refused("failed")
    return auth.confirm(conn, dict(conn.execute(select(users).where(users.c.id == uid)).mappings().one()))


def local(path: str) -> str:
    """Only ever return to a page on this site."""
    plain = path.startswith("/") and not path.startswith("//") and "\\" not in path and path.isprintable()
    return path if plain and len(path) <= 500 else "/"


def leave(path: str) -> RedirectResponse:
    answer = RedirectResponse(mail.SITE + path, 303)
    answer.delete_cookie(FLOW, path=PATH)
    return answer


@router.get("/methods")
def methods() -> Row:
    return dict(oidc=bool(ISSUER), providers=PROVIDERS if ISSUER else [])


@router.get("/oidc/start")
def start(request: Request, next: str = "/", provider: str = "", join: bool = False, invited: str = "") -> RedirectResponse:
    if not ISSUER:
        raise HTTPException(404, "Not found.")
    limit("ip:" + client(request), "oidc", 40, 900)
    flow = dict(state=token_urlsafe(24), nonce=token_urlsafe(24), verifier=token_urlsafe(48),
                next=local(next), invited=invited[:24])
    challenge = base64.urlsafe_b64encode(sha256(flow["verifier"].encode()).digest()).rstrip(b"=").decode()
    query = dict(client_id=CLIENT, response_type="code", scope="openid email", redirect_uri=CALLBACK, state=flow["state"],
                 nonce=flow["nonce"], code_challenge=challenge, code_challenge_method="S256")
    if provider in PROVIDERS:
        query["kc_idp_hint"] = provider
    elif join:
        query["prompt"] = "create"
    try:
        answer = RedirectResponse(f"{endpoints()['authorization_endpoint']}?{urlencode(query)}", 303)
    except (httpx.HTTPError, ValueError, KeyError, Refused):
        logger.exception("The identity provider did not answer")
        return leave("/login?problem=failed")
    # Lax, not strict: the way back is a navigation from the provider's site.
    answer.set_cookie(FLOW, base64.urlsafe_b64encode(json.dumps(flow).encode()).decode(), max_age=3600, httponly=True,
                      samesite="lax", secure=auth.SECURE, path=PATH)
    return answer


@router.get("/oidc/callback")
def callback(request: Request, conn: Db, code: str = "", state: str = "") -> RedirectResponse:
    if not ISSUER:
        raise HTTPException(404, "Not found.")
    limit("ip:" + client(request), "oidc", 40, 900)
    try:
        flow = json.loads(base64.urlsafe_b64decode(request.cookies.get(FLOW, "")))
        if not code or not hmac.compare_digest(flow["state"].encode(), state.encode()):
            raise Refused("failed")
        claims = exchange(code, flow["verifier"])
        check(claims, flow["nonce"])
        user = account(conn, claims, flow["invited"])
    except Refused as problem:
        return leave(f"/login?problem={problem}")
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        logger.warning("A sign-in could not be completed", exc_info=True)
        return leave("/login?problem=failed")
    if user["status"] != "active":
        return leave("/login?problem=closed")
    unnamed = user["handle"].startswith(auth.UNNAMED)
    answer = leave("/welcome?" + urlencode(dict(next=flow["next"])) if unnamed else local(flow["next"]))
    auth.start_session(conn, answer, user["id"])
    return answer


def logout_url() -> str:
    """Where to end the provider's session too, or the next person at this computer is signed straight back in."""
    try:
        end = endpoints().get("end_session_endpoint") if ISSUER else ""
    except (httpx.HTTPError, ValueError, KeyError, Refused):
        return ""
    return f"{end}?{urlencode(dict(client_id=CLIENT, post_logout_redirect_uri=mail.SITE + '/'))}" if end else ""
