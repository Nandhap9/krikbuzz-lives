"""Read-only contract test against one or more matching servers. No accounts needed."""

import argparse
import asyncio
import json
import time
from urllib.parse import urlsplit
import httpx
from websockets.asyncio.client import connect


async def check(urls, clients, count):
    urls = [u.rstrip("/") for u in urls]

    def socket(url, since):
        p = urlsplit(url)
        scheme = "wss" if p.scheme == "https" else "ws"
        return connect(
            f"{scheme}://{p.netloc}/ws?matchId=demo&since={since}",
            open_timeout=12,
            close_timeout=2,
        )

    async with httpx.AsyncClient(timeout=12) as client:
        health = await client.get(urls[0] + "/api/health")
        assert health.json() == {"status": "ok"}, health.status_code
        after = (await client.get(urls[0] + "/api/matches")).json()[0]["seq"]
        ready = asyncio.Event()
        waiting = 0

        async def fan(index):
            nonlocal waiting
            async with socket(urls[index % len(urls)], after) as ws:
                waiting += 1
                if waiting == clients:
                    ready.set()
                received = {}
                seq = after
                live = False
                async with asyncio.timeout(count * 4 + 20):
                    async for raw in ws:
                        msg = json.loads(raw)
                        if msg["type"] == "sync":
                            live = True
                        if msg["type"] != "ball":
                            continue
                        seq += 1
                        assert msg["seq"] == seq, (index, seq, msg["seq"])
                        if live and ready.is_set():
                            received[seq] = time.time_ns() // 1000000 - msg["timestamp"]
                        if len(received) >= count + 1:
                            break
                return received

        results = await asyncio.gather(*(fan(i) for i in range(clients)))
        shared = sorted(set.intersection(*(set(x) for x in results)))
        assert len(shared) >= count, "Too few deliveries in common"
        delays = sorted(x[k] for x in results for k in shared[-count:])
        print(
            f"{len(delays)} deliveries to {clients} fans across {len(urls)} host(s). "
            f"p50={delays[len(delays) // 2]}ms p95={delays[int(len(delays) * 0.95)]}ms max={max(delays)}ms"
        )
        assert max(delays) < 1000 and min(delays) >= -100, "Check clocks and latency"
        cursor = shared[-1] - min(4, len(shared))
        history = (
            await client.get(urls[-1] + f"/api/matches/demo/balls?since={cursor}")
        ).json()["balls"]
        expected = [b["seq"] for b in history]
        assert expected == list(range(cursor + 1, cursor + len(expected) + 1))
        assert len(expected) >= min(4, len(shared))
        received = []
        async with socket(urls[-1], cursor) as ws, asyncio.timeout(8):
            async for raw in ws:
                m = json.loads(raw)
                if m["type"] == "ball":
                    received.append(m["seq"])
                if len(received) > len(expected):
                    break
        assert received == expected + [expected[-1] + 1], received
        print(f"Replay from {cursor} plus next delivery OK: {received}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("urls", nargs="+")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--balls", type=int, default=5)
    options = parser.parse_args()
    asyncio.run(check(options.urls, options.clients, options.balls))
