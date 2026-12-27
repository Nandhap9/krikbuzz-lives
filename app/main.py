import asyncio
import json
import logging
import os
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Query, WebSocket, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from . import auth, cricket, push, store
from .assistant import Assistant
from .hub import Hub

load_dotenv()
log = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent.parent


class Pick(BaseModel):
    innings: int = Field(gt=0, strict=True)
    over: int = Field(ge=1, le=20, strict=True)
    bucket: Literal["0-5", "6-10", "11+"]


def clean(value):
    value = " ".join(value.split())
    if not value or not value.isprintable():
        raise ValueError("Empty message")
    return value


class Chat(BaseModel):
    text: str = Field(max_length=280)
    _clean = field_validator("text")(clean)


class Question(BaseModel):
    question: str = Field(max_length=240)
    _clean = field_validator("question")(clean)


class Simulation(BaseModel):
    outcome: Literal["0", "1", "2", "3", "4", "6", "Wd", "Nb", "W"] | None = None


class PushKeys(BaseModel):
    p256dh: str = Field(pattern=r"^[A-Za-z0-9_-]{87}$")
    auth: str = Field(pattern=r"^[A-Za-z0-9_-]{22}$")


class Subscription(BaseModel):
    endpoint: str = Field(max_length=2048)
    keys: PushKeys


class Endpoint(BaseModel):
    endpoint: str = Field(max_length=2048)


async def enrich(hub, ai, ball, score):
    async def line():
        if value := await ai.commentary(ball):
            await asyncio.to_thread(store.update_ai, hub.path, ball, value)
            hub.signal()

    async def summary():
        if value := await ai.summary(score):
            await asyncio.to_thread(store.update_ai, hub.path, ball, None, value)
            hub.signal()

    hub.spawn(line())
    if score["ended"]:
        hub.spawn(summary())


def on_delivery(state, ball, score):
    state.hub.signal()
    if state.ai.key:
        state.hub.spawn(enrich(state.hub, state.ai, ball, score))
    if ball["wicket"] and push.enabled():
        state.hub.spawn(push.notify(state.path, ball))


async def simulator(state):
    while True:
        try:
            result = await asyncio.to_thread(store.advance, state.path, state.interval)
            if result:
                on_delivery(state, *result)
                await asyncio.sleep(state.interval / 1000 - 0.05)
        except Exception:
            log.exception("Simulator tick failed")
        await asyncio.sleep(0.075)


def create_app(path=None, *, simulate=True, seed=52, interval=2450, redis_url=None):
    path = path or os.getenv("DB_PATH", "data/live.sqlite3")

    @asynccontextmanager
    async def life(app):
        st = app.state
        st.path = path
        st.interval = interval
        st.limits = auth.Limits()
        st.cpu = asyncio.Semaphore(3)
        st.ai = Assistant()
        cursor = store.init(path, interval, seed)
        st.hub = Hub(
            path, cursor, redis_url if redis_url is not None else os.getenv("REDIS_URL")
        )
        st.hub.spawn(st.hub.pump())
        if st.hub.redis:
            st.hub.spawn(st.hub.subscribe())
        if simulate:
            st.hub.spawn(simulator(st))
        try:
            yield
        finally:
            await st.hub.close()
            await st.ai.client.aclose()

    app = FastAPI(title="Krikbuzz Live", lifespan=life, docs_url=None, redoc_url=None)
    app.include_router(auth.router)
    st = app.state

    @app.middleware("http")
    async def headers(request: Request, call_next):
        if int(request.headers.get("content-length", "0")) > 16384:
            return JSONResponse({"detail": "Payload too large"}, status_code=413)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' wss: ws:; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        )
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation(request, exc):
        field = str(exc.errors()[0]["loc"][-1])
        return JSONResponse(
            {"detail": f"Check your {field} and try again."}, status_code=422
        )

    @app.get("/api/health")
    async def health():
        return {"status": "ok"}

    @app.get("/api/ai/status")
    async def ai_status():
        return {
            "provider": "Gemini"
            if st.ai.gemini
            else ("openai-compatible" if st.ai.key else "local"),
            "configured": bool(st.ai.key),
            "model": st.ai.model if st.ai.key else None,
        }

    @app.get("/api/matches")
    async def matches():
        with store.transaction(path) as db:
            return [store.snapshot(db)]

    @app.get("/api/matches/demo")
    async def detail():
        with store.transaction(path) as db:
            match = store.snapshot(db)
            feed = [
                store.unpack(r)
                for r in db.execute("SELECT * FROM balls ORDER BY seq DESC LIMIT 60")
            ]
            return dict(
                match=match,
                balls=feed[::-1],
                chats=store.chats(db),
                leaderboard=store.board(db),
                aiConfigured=bool(st.ai.key),
                aiProvider="Gemini"
                if st.ai.gemini
                else ("provider" if st.ai.key else "local"),
                pushKey=os.getenv("VAPID_PUBLIC_KEY") if push.enabled() else None,
            )

    @app.get("/api/matches/demo/balls")
    async def balls(since: int = Query(0, ge=0, le=2**63 - 1)):
        with store.transaction(path) as db:
            high = store.state(db)["seq"]

        async def stream():
            yield '{"balls":['
            cursor = since
            while cursor < high:
                rows = await asyncio.to_thread(store.page, path, cursor, high)
                yield ("," if cursor != since else "") + ",".join(
                    store.encode(r) for r in rows
                )
                cursor = rows[-1]["seq"]
            yield "]}"

        return StreamingResponse(stream(), media_type="application/json")

    @app.websocket("/ws")
    async def stream(ws: WebSocket, matchId: str, since: int = Query(0, ge=0)):
        if matchId != "demo":
            await ws.close(code=1008)
            return
        await st.hub.serve(ws, since)

    @app.post("/api/matches/demo/simulate")
    async def simulate_one(
        payload: Simulation | None = None, user=Depends(auth.current)
    ):
        if user["role"] != "admin":
            raise HTTPException(403, "Admin only.")
        try:
            result = await asyncio.to_thread(
                store.advance, path, interval, (payload and payload.outcome) or ""
            )
        except ValueError:
            raise HTTPException(409, "A free hit cannot produce this wicket.")
        on_delivery(st, *result)
        return result[0]

    @app.post("/api/matches/demo/predictions")
    async def predict(payload: Pick, user=Depends(auth.current)):
        with store.transaction(path, True) as db:
            nxt = cricket.next_pick(store.state(db))
            if (payload.innings, payload.over) != (nxt["innings"], nxt["over"]):
                raise HTTPException(
                    409, "That over is closed. Pick the next open over."
                )
            try:
                db.execute(
                    "INSERT INTO picks(user,innings,num,bucket) VALUES(?,?,?,?)",
                    (user["id"], payload.innings, payload.over, payload.bucket),
                )
            except sqlite3.IntegrityError:
                raise HTTPException(
                    409, "Your prediction for this over is already locked."
                )
        return {"prediction": payload.model_dump()}

    @app.get("/api/matches/demo/predictions")
    async def my_picks(user=Depends(auth.current)):
        with store.transaction(path) as db:
            rows = db.execute(
                """SELECT innings,num AS over,bucket,points,void FROM picks WHERE user=?
                          ORDER BY innings DESC,num DESC LIMIT 12""",
                (user["id"],),
            )
            return {"predictions": [dict(r) for r in rows]}

    @app.get("/api/matches/demo/leaderboard")
    async def leaderboard():
        with store.transaction(path) as db:
            return {"leaderboard": store.board(db)}

    @app.get("/api/matches/demo/chat")
    async def history():
        with store.transaction(path) as db:
            return {"messages": store.chats(db)}

    @app.post("/api/matches/demo/chat")
    async def chat(payload: Chat, user=Depends(auth.current)):
        def guard(db):
            n = db.execute(
                "SELECT COUNT(*) FROM chats WHERE user=? AND ts>?",
                (user["id"], store.now() - 10000),
            ).fetchone()[0]
            if n >= 5:
                raise HTTPException(
                    429, "Five messages per 10 seconds. Give it a moment."
                )

        with store.transaction(path) as db:
            guard(db)
        st.limits.check(("review", user["id"]), 20, 10)
        try:
            allowed = await st.ai.allow(payload.text)
        except RuntimeError:
            raise HTTPException(503, "Chat review is temporarily unavailable.")
        if not allowed:
            raise HTTPException(422, "Please keep the conversation respectful.")
        with store.transaction(path, True) as db:
            guard(db)  # Concurrent reviews may have completed since the initial check.
            ts = store.now()
            key = db.execute(
                "INSERT INTO chats(user,text,ts) VALUES(?,?,?)",
                (user["id"], payload.text, ts),
            ).lastrowid
            msg = dict(
                id=key,
                userId=user["id"],
                name=user["name"],
                text=payload.text,
                timestamp=ts,
            )
            store.event(db, dict(type="chat", message=msg))
        st.hub.signal()
        return {"message": msg}

    @app.post("/api/matches/demo/ask")
    async def ask(request: Request, payload: Question):
        st.limits.check(("ask", request.client.host if request.client else "-"), 30, 60)
        with store.transaction(path) as db:
            score = store.state(db)
            last = store.unpack(
                db.execute("SELECT * FROM balls ORDER BY seq DESC LIMIT 1").fetchone()
            )
        reply = await st.ai.answer(payload.question, score, last)
        return {"answer": reply, "seq": score["seq"]}

    @app.post("/api/matches/demo/push")
    async def subscribe(payload: Subscription, user=Depends(auth.current)):
        if not push.enabled():
            raise HTTPException(503, "Push notifications have not been configured.")
        if not push.trusted(payload.endpoint):
            raise HTTPException(422, "Unsupported notification service.")
        with store.transaction(path, True) as db:
            if (
                db.execute(
                    "SELECT count(*) FROM pushes WHERE user=?", (user["id"],)
                ).fetchone()[0]
                >= 5
            ):
                raise HTTPException(429, "Device limit reached.")
            db.execute(
                "INSERT OR REPLACE INTO pushes VALUES(?,?,?)",
                (payload.endpoint, user["id"], json.dumps(payload.model_dump())),
            )
        return {"status": "ok"}

    @app.delete("/api/matches/demo/push")
    async def unsubscribe(payload: Endpoint, user=Depends(auth.current)):
        with store.transaction(path, True) as db:
            db.execute(
                "DELETE FROM pushes WHERE endpoint=? AND user=?",
                (payload.endpoint, user["id"]),
            )
        return {"status": "ok"}

    app.mount("/", StaticFiles(directory=ROOT / "static", html=True), name="client")
    return app


app = create_app()
