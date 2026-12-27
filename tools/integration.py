"""Ephemeral real TCP sockets on loopback for contract/load tests only."""

import argparse
import asyncio
import os
import socket
import tempfile
import uvicorn
from app.main import create_app
from tools.load_test import check


async def run(redis, interval, count):
    os.environ.pop("LLM_API_KEY", None)
    with tempfile.TemporaryDirectory() as t:
        servers = []
        tasks = []
        urls = []
        for i in range(2 if redis else 1):
            app = create_app(t + "/test.sqlite3", interval=interval, redis_url=redis)
            s = socket.socket()
            s.bind(("127.0.0.1", 0))
            urls.append("http://127.0.0.1:" + str(s.getsockname()[1]))
            server = uvicorn.Server(
                uvicorn.Config(app, log_level="error", ws="websockets-sansio")
            )
            servers.append(server)
            tasks.append(asyncio.create_task(server.serve(sockets=[s])))
            async with asyncio.timeout(12):
                while not server.started:
                    await asyncio.sleep(0.02)
        try:
            await check(urls, 50, count)
        finally:
            for server in servers:
                server.should_exit = True
            await asyncio.gather(*tasks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--redis", default="")
    parser.add_argument("--interval", type=int, default=2450)
    parser.add_argument("--balls", type=int, default=5)
    args = parser.parse_args()
    asyncio.run(run(args.redis, args.interval, args.balls))
