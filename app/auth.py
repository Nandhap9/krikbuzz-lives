"""Opaque sessions with roles re-read from storage on every authenticated request."""

import asyncio
import hashlib
import re
import secrets
import sqlite3
import time
from collections import deque
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from .assistant import abusive
from .store import now, transaction

router = APIRouter(prefix="/api/auth")
hasher = PasswordHasher(memory_cost=32768, time_cost=3, parallelism=1)
DUMMY = hasher.hash(secrets.token_hex(24))


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Invalid email")
        return value


class Signup(Credentials):
    name: str = Field(min_length=1, max_length=36)

    @field_validator("name")
    @classmethod
    def valid_name(cls, value):
        value = value.strip()
        if not value or not value.isprintable() or abusive(value):
            raise ValueError("Choose another name")
        return value


class Limits:
    def __init__(self):
        self.windows = {}

    def check(self, key, limit, seconds):
        t = time.monotonic()
        if len(self.windows) > 4096:
            self.windows = {
                k: q for k, q in self.windows.items() if q and q[-1] > t - 60
            }
        window = self.windows.setdefault(key, deque())
        while window and window[0] <= t - seconds:
            window.popleft()
        if len(window) >= limit:
            raise HTTPException(429, "Too many requests. Try again shortly.")
        window.append(t)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def session(db, user):
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions VALUES(?,?,?)",
        (digest(token), user["id"], now() + 7 * 86400000),
    )
    return {
        "token": token,
        "user": {k: user[k] for k in ("id", "email", "name", "role")},
    }


def bearer(request):
    prefix, _, value = request.headers.get("authorization", "").partition(" ")
    if prefix.lower() != "bearer" or not value:
        raise HTTPException(401, "Sign in to continue.")
    return digest(value)


async def current(request: Request):
    with transaction(request.app.state.path) as db:
        row = db.execute(
            """SELECT u.id,u.email,u.name,u.role FROM users u JOIN sessions s
                 ON u.id=s.user WHERE s.digest=? AND s.expires>?""",
            (bearer(request), now()),
        ).fetchone()
    if not row:
        raise HTTPException(401, "Your session expired. Sign in again.")
    return dict(row)


def check(request):
    request.app.state.limits.check(
        ("auth", request.client.host if request.client else "-"), 30, 60
    )


@router.post("/signup")
async def signup(request: Request, payload: Signup):
    check(request)
    async with request.app.state.cpu:
        secret = await asyncio.to_thread(hasher.hash, payload.password)
    with transaction(request.app.state.path, True) as db:
        try:
            uid = db.execute(
                "INSERT INTO users(name,email,secret,role) VALUES(?,?,?,'fan')",
                (payload.name, payload.email, secret),
            ).lastrowid
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Email already registered. Try signing in.")
        return session(
            db, dict(id=uid, name=payload.name, email=payload.email, role="fan")
        )


@router.post("/login")
async def login(request: Request, payload: Credentials):
    check(request)
    with transaction(request.app.state.path) as db:
        row = db.execute(
            "SELECT * FROM users WHERE email=?", (payload.email,)
        ).fetchone()
    async with request.app.state.cpu:
        try:
            await asyncio.to_thread(
                hasher.verify, row["secret"] if row else DUMMY, payload.password
            )
        except VerifyMismatchError:
            raise HTTPException(401, "Incorrect email or password.")
    if not row:
        raise HTTPException(401, "Incorrect email or password.")
    with transaction(request.app.state.path, True) as db:
        return session(db, row)


@router.post("/logout")
async def logout(request: Request):
    with transaction(request.app.state.path, True) as db:
        db.execute("DELETE FROM sessions WHERE digest=?", (bearer(request),))
    return {"status": "ok"}
