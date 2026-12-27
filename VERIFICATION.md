# Verification record

Initial checks on 22 December 2026 using a Linux development environment with Python 3.12 and Node 24.

## Gemini and Vercel checks on 27 December 2026

* The production Vercel domain served 400 of 400 live deliveries to 50 WebSocket clients. In this run the median was 164 ms, p95 was 182 ms and the maximum was 214 ms. Reconnection replay was ordered. This was the deployment check before enabling Gemini.
* Ran the Worker with synthetic data and an in-memory database against the real Gemini 3.5 Flash-Lite API. Verified commentary batches, exactly three distinct highlights, a grounded answer and moderation of a benign message. A slower response initially exceeded the interactive deadline. The Worker now waits up to 9.5 seconds for an interactive response. Commentary and summary run separately from the delivery path.
* Confirmed the public service returned Gemini commentary, three highlights and a top-scorer answer. A weather question received a refusal. The live-message moderation test used a local test database to avoid posting to public chat.
* Ran 15 Python tests and the 50-client Python integration test. Ran the Node relay, Worker and Gemini tests. Simulated invalid output, blocking, authentication checks and 429 quota errors without using live prompts for those failure cases.

## Live connection tests

The read-only client opened 50 independent WebSockets, checked sequential ordering and timed eight shared live deliveries on each. Latency is the receiving machine's clock minus the server delivery timestamp. It includes network time and is sensitive to clock skew and region. After the run, a client reconnected from four balls back, compared its replay to REST history and checked the next sequence. The table reports individual measurements from this environment.

| Run | Received | Median | p95 | Max | Replay |
| --- | ---: | ---: | ---: | ---: | --- |
| Public Worker, first release | 400/400 | 17 ms | 26 ms | 45 ms | Passed |
| Public Worker, updated release | 400/400 | 17 ms | 23 ms | 40 ms | Passed |
| Two Python instances, two Redis subscribers | 400/400 | 7 ms | 12 ms | 12 ms | Passed |
| Two Python instances, Redis offline | 400/400 | 104 ms | 224 ms | 225 ms | Passed |

The second public run reconnected at sequence 266 and received 267 through 272. The sequence had already crossed the 249-delivery loop boundary.

To repeat the public test while the demo is available, install the test dependencies and run the following command.

```sh
python -m tools.load_test https://krikbuzz-live-t20-a79c.nimbleturnip2048.chatgpt.site --clients 50 --balls 8
```

## Coverage

* **Python** — 14 unit and contract tests pass after a clean dependency install. They cover illegal deliveries, wickets, free hits, target chases, over limits, reconciliation across 25 innings, duplicate submissions, lock timing, scoring, void picks, sessions, chat, stored replay, persistence, model failures, unsupported questions and push destination checks.
* **Worker** — `node tests/edge.mjs` exercises the built Worker with a local SQLite adapter for D1. It covers fan roles, replay, picks, scoring, chat limits, Q&A and a complete match loop.
* **Public API** — Health, match state, signup, login, logout, authenticated picks lookup, blocked fan simulation, Q&A, replay and live fan-out were checked against the deployed service. Chat tests used isolated databases to avoid posting test messages in the public room.
* **Browser** — Checked the live scoreboard, scorecard, match questions and feed on desktop. Checked the layout in 320, 390 and 480 CSS pixel frames. The frames exercised the HTTP fallback. The public top-level page and socket load test used WebSockets.

## Limits

The December 22 run used a mocked provider. The December 27 run tested Gemini as described above. Future Gemini availability depends on account status and remaining quota. VAPID key generation and parsing were checked, but a remote notification was not delivered to a physical device. Microphone recognition and installed offline behaviour were not tested on real phones. The Windows launcher and Docker configurations were prepared on Linux without a Windows host or Docker daemon.

These short runs establish observed performance at test time. Availability through 31 January 2027 and latency for every network or region remain unverified.

