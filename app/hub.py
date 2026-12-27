"""Single ordered event pump per server. Redis is a wake-up hint, SQLite owns order."""

import asyncio
import anyio
import json
import logging
from contextlib import suppress
import redis.asyncio as redis
from redis.exceptions import RedisError
from fastapi import WebSocketDisconnect
from . import store

log = logging.getLogger(__name__)
CHANNEL = "krikbuzz:demo:events"


class Hub:
    def __init__(self, path, cursor, redis_url):
        self.path = path
        self.cursor = cursor
        self.clients = set()
        self.wake = asyncio.Event()
        self.redis = (
            redis.from_url(redis_url, socket_connect_timeout=1, socket_timeout=3)
            if redis_url
            else None
        )
        self.tasks = set()

    def spawn(self, work):
        task = asyncio.create_task(work)
        self.tasks.add(task)
        task.add_done_callback(self.finished)

    def finished(self, task):
        self.tasks.discard(task)
        if not task.cancelled() and task.exception():
            log.error("Background task failed", exc_info=task.exception())

    async def close(self):
        for task in list(self.tasks):
            task.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)
        if self.redis:
            await self.redis.aclose()

    def signal(self):
        self.wake.set()
        if self.redis:
            self.spawn(self.publish())

    async def publish(self):
        with suppress(RedisError):
            await self.redis.publish(CHANNEL, "new")

    async def subscribe(self):
        while True:
            try:
                async with self.redis.pubsub() as sub:
                    await sub.subscribe(CHANNEL)
                    while True:
                        msg = await sub.get_message(
                            ignore_subscribe_messages=True, timeout=1
                        )
                        if msg:
                            self.wake.set()
            except RedisError:
                log.warning("Redis offline, using event log")
                await asyncio.sleep(2)

    async def pump(self):
        while True:
            try:
                # Recover committed rows if a process died between COMMIT and PUBLISH.
                with suppress(TimeoutError):
                    await asyncio.wait_for(self.wake.wait(), 0.32)
                self.wake.clear()
                while rows := await asyncio.to_thread(
                    store.pending, self.path, self.cursor
                ):
                    if rows[0]["id"] != self.cursor + 1:
                        # Cursor fell off the short outbox. Full replay uses the permanent log.
                        for q in list(self.clients):
                            self.disconnect(q)
                    for r in rows:
                        raw = r["body"]
                        msg = json.loads(raw)
                        seq = msg["seq"] if msg["type"] == "ball" else None
                        for q in list(self.clients):
                            if q.full():
                                self.disconnect(q)
                            else:
                                q.put_nowait((raw, seq))
                        self.cursor = r["id"]
            except Exception:
                log.exception("Reading match events")
                await asyncio.sleep(0.2)

    def disconnect(self, q):
        self.clients.discard(q)
        while not q.empty():
            q.get_nowait()
        q.put_nowait(None)

    async def send(self, ws, q, since):
        # Register before the high-water read. A ball racing this read is either
        # replayed, queued or both. The sequence fence removes the overlap.
        with store.transaction(self.path) as db:
            match = store.snapshot(db)
        high = match["seq"]
        if since > high:
            await ws.close(code=1008, reason="Invalid cursor")
            return
        while since < high:
            rows = await asyncio.to_thread(store.page, self.path, since, high)
            for ball in rows:
                if q not in self.clients:
                    await ws.close(code=1013)
                    return
                await ws.send_text(store.encode(ball))
                since = ball["seq"]
        await ws.send_text(store.encode(dict(type="sync", match=match)))
        while True:
            item = await q.get()
            if item is None:
                await ws.close(code=1013)
                return
            raw, seq = item
            if seq is not None:
                if seq <= since:
                    continue
                if seq != since + 1:
                    await ws.close(code=1013)
                    return
                since = seq
            await asyncio.wait_for(ws.send_text(raw), timeout=5)

    async def serve(self, ws, since):
        await ws.accept()
        q = asyncio.Queue(maxsize=256)
        self.clients.add(q)

        async def reader():
            while True:
                message = await ws.receive()
                if message["type"] == "websocket.disconnect":
                    return

        tasks = [
            asyncio.create_task(self.send(ws, q, since)),
            asyncio.create_task(reader()),
        ]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in done:
                t.result()
        except (WebSocketDisconnect, RuntimeError, OSError, TimeoutError):
            pass
        finally:
            self.clients.discard(q)
            for t in tasks:
                t.cancel()
            with anyio.CancelScope(shield=True):
                await asyncio.gather(*tasks, return_exceptions=True)
