"""Accounts and sessions. Passwords use scrypt; the cookie holds a random token stored only as a hash."""
import hashlib
import hmac
import os
import re
from datetime import timedelta
from secrets import token_bytes, token_urlsafe

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from .db import sessions, users
from .deps import COOKIE, Db, Member, Row, Viewer, client, digest, limit, now, text

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
LIFETIME = timedelta(days=30)
SECURE = os.getenv("LDL_SECURE_COOKIES", "") == "1"   # set to 1 behind HTTPS
ADMIN_EMAIL = os.getenv("LDL_ADMIN_EMAIL", "").lower()
HANDLE = re.compile(r"^[a-z0-9][a-z0-9_-]{2,23}$")
RESERVED = {"me", "admin", "review", "api", "you", "guest"}


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return salt.hex() + "$" + key.hex()


def check_password(password: str, stored: str) -> bool:
    salt, _, key = stored.partition("$")
    return hmac.compare_digest(hash_password(password, bytes.fromhex(salt)), stored) if key else False


DUMMY = hash_password("no such account")


class Credentials(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=200)
    password: str = Field(min_length=8, max_length=200)


class Signup(Credentials):
    handle: text(24, 3)


def public(user: Row) -> Row:
    return {k: user[k] for k in ("id", "handle", "role", "bio")}


def start_session(conn: Db, response: Response, user_id: str) -> None:
    token = token_urlsafe(32)
    conn.execute(sessions.insert().values(token=digest(token), user=user_id, expires=now() + LIFETIME))
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=SECURE,
                        max_age=int(LIFETIME.total_seconds()))


@router.post("/signup", status_code=201)
def signup(data: Signup, conn: Db, response: Response, request: Request) -> Row:
    limit("ip:" + client(request), "signup", 5, 3600)
    handle, email = data.handle.lower(), data.email.lower()
    if not HANDLE.match(handle) or handle in RESERVED:
        raise HTTPException(422, "Handles use 3–24 letters, numbers, dashes or underscores.")
    taken = conn.scalar(select(func.count()).select_from(users)
                        .where(or_(users.c.email == email, users.c.handle == handle)))
    if taken:
        raise HTTPException(409, "That email or handle is already in use.")
    # The configured address is promoted only while the site has no admin, so it cannot be claimed later.
    no_admin = not conn.scalar(select(func.count()).select_from(users).where(users.c.role == "admin"))
    role = "admin" if ADMIN_EMAIL and email == ADMIN_EMAIL and no_admin else "member"
    try:
        # ponytail: no email verification yet; add it with a mail provider before public launch.
        uid = conn.execute(users.insert().values(email=email, handle=handle, role=role,
                                                 pw=hash_password(data.password))).inserted_primary_key[0]
    except IntegrityError:
        raise HTTPException(409, "That email or handle is already in use.")
    start_session(conn, response, uid)
    return dict(id=uid, handle=handle, role=role, bio="")


@router.post("/login")
def login(data: Credentials, conn: Db, response: Response, request: Request) -> Row:
    limit("email:" + data.email.lower(), "login", 10, 900)
    limit("ip:" + client(request), "login", 40, 900)
    user = conn.execute(select(users).where(users.c.email == data.email.lower())).mappings().first()
    # Unknown emails still pay for one hash, so response time does not reveal which accounts exist.
    right = check_password(data.password, user["pw"] if user else DUMMY)
    if not user or not right or user["status"] != "active":
        raise HTTPException(401, "Email or password is incorrect.")
    start_session(conn, response, user["id"])
    return public(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, conn: Db) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        conn.execute(sessions.delete().where(sessions.c.token == digest(token)))
    response.delete_cookie(COOKIE)


@router.get("/me")
def me(user: Viewer) -> Row | None:
    return public(user) if user else None


class Profile(BaseModel):
    bio: text(280, 0)


@router.patch("/me")
def update(data: Profile, user: Member, conn: Db) -> Row:
    conn.execute(users.update().where(users.c.id == user["id"]).values(bio=data.bio))
    return public({**user, "bio": data.bio})
