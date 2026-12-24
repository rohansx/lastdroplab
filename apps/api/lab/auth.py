"""Accounts and sessions. Passwords use scrypt; the cookie holds a random token stored only as a hash."""
import hashlib
import hmac
import os
import re
from datetime import timedelta
from secrets import token_bytes, token_urlsafe

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from . import mail
from .db import TESTING, inbox, insert_ignore, sessions, tokens, users
from .deps import COOKIE, REQUIRE_VERIFIED, Db, Member, Row, Viewer, client, digest, limit, now, text

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
LIFETIME = timedelta(days=30)
SECURE = os.getenv("LDL_SECURE_COOKIES", "") == "1"   # set to 1 behind HTTPS
ADMIN_EMAIL = os.getenv("LDL_ADMIN_EMAIL", "").lower()
HANDLE = re.compile(r"^[a-z0-9][a-z0-9_-]{2,23}$")
RESERVED = {"me", "admin", "review", "api", "you", "guest"}
UNNAMED = "new-"      # someone who came through an identity provider and has not picked a handle yet


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return salt.hex() + "$" + key.hex()


def check_password(password: str, stored: str) -> bool:
    salt, _, key = stored.partition("$")
    return hmac.compare_digest(hash_password(password, bytes.fromhex(salt)), stored) if key else False


def passwords() -> None:
    """With an identity provider, passwords live there. A second way in here would skip its checks."""
    from . import oidc     # it builds on this module
    if oidc.ISSUER:
        raise HTTPException(409, "Sign in with the buttons on the sign-in page.")


DUMMY = hash_password("no such account")


class Credentials(BaseModel):
    email: str = Field(pattern=r"""^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$""", max_length=200)   # one plain address
    password: str = Field(min_length=8, max_length=200)


class Signup(Credentials):
    handle: text(24, 3)
    invited_by: text(24, 0) = ""   # handle from the shared link that brought them here, if any


def public(user: Row) -> Row:
    return dict({k: user[k] for k in ("id", "handle", "role", "bio", "verified", "email_updates")},
                must_verify=REQUIRE_VERIFIED)


def issue(conn: Db, user_id: str, purpose: str, life: timedelta) -> str:
    """One live emailed token per purpose. Only its hash is stored."""
    conn.execute(tokens.delete().where(tokens.c.user == user_id, tokens.c.purpose == purpose))
    token = token_urlsafe(32)
    conn.execute(tokens.insert().values(token=digest(token), user=user_id, purpose=purpose, expires=now() + life))
    return token


def redeem(conn: Db, token: str, purpose: str) -> Row:
    row = conn.execute(select(users).join(tokens, tokens.c.user == users.c.id).where(
        tokens.c.token == digest(token), tokens.c.purpose == purpose, tokens.c.expires > now())).mappings().first()
    # The delete is the claim: of two requests racing with one link, only one removes the row.
    if not row or conn.execute(tokens.delete().where(tokens.c.token == digest(token))).rowcount != 1:
        raise HTTPException(410, "That link has expired or was already used. Ask for a new one.")
    return dict(row)


def confirm(conn: Db, user: Row, **values: object) -> Row:
    """Mark the address as confirmed. Only here does the configured admin address earn its role when
    confirmation is required: reaching this point means the caller can read that inbox."""
    values = dict(values, verified=True)
    no_admin = not conn.scalar(select(func.count()).select_from(users).where(users.c.role == "admin"))
    if ADMIN_EMAIL and user["email"] == ADMIN_EMAIL and no_admin:
        values["role"] = "admin"
    conn.execute(users.update().where(users.c.id == user["id"]).values(**values))
    conn.execute(tokens.delete().where(tokens.c.user == user["id"], tokens.c.purpose == "verify"))
    if user["invited_by"] and not user["verified"]:
        # Thanked only once the newcomer has a real inbox, so made-up sign-ups cannot fill someone's updates.
        insert_ignore(conn, inbox, user=user["invited_by"], event=f"invite:{user['id']}",
                      text=f"@{user['handle']} joined from your link.", link=f"/u/{user['handle']}")
    return {**user, **values}


def send_verification(conn: Db, tasks: BackgroundTasks, user_id: str, email: str) -> None:
    link = f"{mail.SITE}/verify?token={issue(conn, user_id, 'verify', timedelta(days=3))}"
    # Mail goes out after the response, once the transaction has committed and its connection is back in the pool.
    tasks.add_task(mail.send, email, "Confirm your email for Last Drop Lab",
              f"Welcome to the lab.\n\nConfirm this address to post results and briefs:\n{link}\n\n"
              "The link works once and lasts three days. If you did not sign up, ignore this message.")


def start_session(conn: Db, response: Response, user_id: str) -> None:
    token = token_urlsafe(32)
    conn.execute(sessions.insert().values(token=digest(token), user=user_id, expires=now() + LIFETIME))
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=SECURE,
                        max_age=int(LIFETIME.total_seconds()))


@router.post("/signup", status_code=201, dependencies=[Depends(passwords)])
def signup(data: Signup, conn: Db, response: Response, request: Request, tasks: BackgroundTasks) -> Row:
    limit("ip:" + client(request), "signup", 5, 3600)
    handle, email = data.handle.lower(), data.email.lower()
    if not HANDLE.match(handle) or handle in RESERVED or handle.startswith(UNNAMED):
        raise HTTPException(422, "Handles use 3–24 letters, numbers, dashes or underscores.")
    taken = conn.scalar(select(func.count()).select_from(users)
                        .where(or_(users.c.email == email, users.c.handle == handle)))
    if taken:
        raise HTTPException(409, "That email or handle is already in use.")
    # The configured address is promoted only while the site has no admin, so it cannot be claimed later.
    no_admin = not conn.scalar(select(func.count()).select_from(users).where(users.c.role == "admin"))
    # When addresses must be confirmed, the grant waits for the confirmation (see `verify`).
    role = "admin" if ADMIN_EMAIL and email == ADMIN_EMAIL and no_admin and not REQUIRE_VERIFIED else "member"
    try:
        inviter = data.invited_by and conn.scalar(select(users.c.id).where(
            users.c.handle == data.invited_by.lower(), users.c.status == "active"))
        uid = conn.execute(users.insert().values(email=email, handle=handle, role=role, invited_by=inviter or None,
                                                 pw=hash_password(data.password))).inserted_primary_key[0]
    except IntegrityError:
        raise HTTPException(409, "That email or handle is already in use.")
    start_session(conn, response, uid)
    send_verification(conn, tasks, uid, email)
    return public(dict(id=uid, handle=handle, role=role, bio="", verified=False, email_updates=True))


@router.post("/login", dependencies=[Depends(passwords)])
def login(data: Credentials, conn: Db, response: Response, request: Request) -> Row:
    limit("ip:" + client(request), "login", 40, 900)   # first, so a blocked address cannot burn other people's quota
    limit("email:" + data.email.lower(), "login", 10, 900)
    user = conn.execute(select(users).where(users.c.email == data.email.lower())).mappings().first()
    # Unknown emails still pay for one hash, so response time does not reveal which accounts exist.
    right = check_password(data.password, user["pw"] if user else DUMMY)
    if not user or not right or user["status"] != "active":
        raise HTTPException(401, "Email or password is incorrect.")
    start_session(conn, response, user["id"])
    return public(user)


@router.post("/logout")
def logout(request: Request, response: Response, conn: Db) -> Row:
    from . import oidc
    token = request.cookies.get(COOKIE)
    if token:
        conn.execute(sessions.delete().where(sessions.c.token == digest(token)))
    response.delete_cookie(COOKIE)
    return dict(next=oidc.logout_url())


@router.get("/me")
def me(user: Viewer) -> Row | None:
    return public(user) if user else None


class Token(BaseModel):
    token: text(100, 1)   # any wrong token gets the same "expired" answer, not a form error


@router.post("/verify")
def verify(data: Token, conn: Db, user: Member) -> Row:
    """Signed in as the account the link was sent for. Otherwise whoever registered someone else's address
    would be confirmed, and promoted, the moment the real owner clicked the email."""
    owner = redeem(conn, data.token, "verify")
    if owner["id"] != user["id"]:
        raise HTTPException(403, "This link belongs to a different account. Sign in to that one and open it again.")
    return public(confirm(conn, owner))


@router.post("/verify/resend", status_code=204)
def resend(conn: Db, user: Member, tasks: BackgroundTasks) -> None:
    limit(user, "verify-mail", 3, 3600)
    if not user["verified"]:
        send_verification(conn, tasks, user["id"], user["email"])


class Forgot(BaseModel):
    email: str = Field(max_length=200)


@router.post("/reset/request", status_code=204, dependencies=[Depends(passwords)])
def forgot(data: Forgot, conn: Db, request: Request, tasks: BackgroundTasks) -> None:
    """Always the same answer, so this cannot be used to find out who has an account."""
    email = data.email.strip().lower()
    limit("ip:" + client(request), "reset-mail", 10, 3600)
    limit("email:" + email, "reset-mail", 3, 3600)
    user = conn.execute(select(users).where(users.c.email == email, users.c.status == "active")).mappings().first()
    if user:
        link = f"{mail.SITE}/reset?token={issue(conn, user['id'], 'reset', timedelta(hours=1))}"
        tasks.add_task(mail.send, email, "Reset your Last Drop Lab password",
                  f"Someone asked to reset the password for this address.\n\nChoose a new one here:\n{link}\n\n"
                  "The link works once and lasts one hour. If it was not you, ignore this message.")


class NewPassword(Token):
    password: str = Field(min_length=8, max_length=200)


@router.post("/reset", status_code=204, dependencies=[Depends(passwords)])
def reset(data: NewPassword, conn: Db) -> None:
    user = redeem(conn, data.token, "reset")
    # They read the inbox, so the address is confirmed too. Every existing session ends, which is also how the
    # real owner of an address takes back an account someone else registered with it.
    confirm(conn, user, pw=hash_password(data.password))
    conn.execute(sessions.delete().where(sessions.c.user == user["id"]))


if TESTING:
    @router.get("/test-outbox")
    def test_outbox() -> list[dict[str, str]]:
        """Exists only under LDL_TESTING, so browser tests can follow emailed links. Never registered otherwise."""
        return mail.outbox

    @router.post("/test-digest")
    def test_digest() -> int:
        """Stands in for the cron job in browser tests."""
        from .digest import run
        return run()


class Profile(BaseModel):
    bio: text(280, 0) | None = None
    handle: text(24, 3) | None = None    # once, by someone who came through an identity provider
    email_updates: bool | None = None


@router.patch("/me")
def update(data: Profile, user: Member, conn: Db) -> Row:
    values = data.model_dump(exclude_none=True)
    if data.handle:
        values["handle"] = handle = data.handle.lower()
        if not user["handle"].startswith(UNNAMED):
            raise HTTPException(409, "You already have a handle.")
        if not HANDLE.match(handle) or handle in RESERVED or handle.startswith(UNNAMED):
            raise HTTPException(422, "Handles use 3–24 letters, numbers, dashes or underscores.")
    if values:
        try:
            conn.execute(users.update().where(users.c.id == user["id"]).values(**values))
        except IntegrityError:
            raise HTTPException(409, "That handle is already in use.")
    return public({**user, **values})


@router.post("/unsubscribe", status_code=204)
def unsubscribe(data: Token, conn: Db) -> None:
    """One click from a digest email, no sign-in: the link itself is the proof."""
    # Not `redeem`: the link keeps working until it expires, so a second click (or a mail scanner that
    # opened it first) still gets a plain "done". Turning the emails off twice harms nobody.
    uid = conn.scalar(select(tokens.c.user).where(
        tokens.c.token == digest(data.token), tokens.c.purpose == "unsub", tokens.c.expires > now()))
    if not uid:
        raise HTTPException(410, "That link has expired. You can turn the emails off in My lab.")
    conn.execute(users.update().where(users.c.id == uid).values(email_updates=False))
