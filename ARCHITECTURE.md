# How Krikbuzz Live works

The public demo and the Python server share the browser code, the scoring rules and the wire contract. They use different storage and scheduling strategies. Both implementations currently host one stream named `demo`. Each game consists of two T20 innings. IDs keep increasing as the stream repeats.

## Follow one ball through the Python server

```mermaid
flowchart TD
  T[Simulator timer] --> A[Delivery transaction]
  C[Admin request] --> A
  A --> B[Ball log and scorecard]
  A --> P[Settle over and picks]
  A --> O[Ordered event log]
  O --> H[Hub on each process]
  R[Redis wake-up] --> H
  H --> Q[Bounded socket queues]
  B --> F[HTTP and socket replay]
  F --> S[Fan connection]
  Q --> S
  B --> L[Async commentary and highlights]
  L --> O
```

`app/main.py` starts the simulator in the FastAPI lifespan. Each process can attempt a tick. In `app/store.py`, SQLite `BEGIN IMMEDIATE` serialises the due-time check and update. Only a process that sees a due tick changes the game. An authorised manual delivery uses the same transaction and resets the next due time. The first startup scores 52 reproducible opening deliveries. The simulator then draws random outcomes. A restart resumes the last committed match. No deliveries are simulated while the Python host is stopped.

The transaction writes the delivery, updated scoreboard, any pick awards, and events. A crash before commit rolls the changes back together. A crash after commit but before a Redis publish leaves a readable event. The short event log keeps approximately 1,024 events for distribution. The separate ball table retains every sequence number, including extras. A score snapshot on live messages lets the UI redraw without replaying the entire match.

The simulator targets 2.45 seconds between deliveries. Its timer and lock contention add some overhead. Commentary and notifications run as separate tasks after commit. The first line is factual even if a provider is slow or unavailable.

## Why a reconnect does not lose balls

Consider a phone that last displayed ball 101. It reconnects using `/ws?matchId=demo&since=101`.

1. The Python hub registers a bounded queue for that connection **before** reading the committed high-water mark, for example 105.
2. It streams rows 102 through 105 in sequence order, in pages of 256. The live event pump can enqueue 105 and 106 while this happens.
3. A `sync` message carries the scoreboard at 105. The sender discards queued ball IDs at or below the last delivered ID and sends 106 next.
4. Each socket has one sender. A slow client cannot block the other clients. A full queue or missing sequence closes the affected socket for a cursor-based retry. The browser applies a second duplicate and gap check.
5. The browser stores scorecard snapshots with their sequence numbers. On page reload it restores the latest cached score, fetches current metadata and asks for the missing sequence range. If the network filters WebSocket upgrades, HTTP polling retrieves missing balls while the socket retries. The online indicator identifies that fallback.

For a new client, `GET /api/matches/demo` provides a recent window and the current cursor. `since=0` explicitly asks for the full retained history. The history endpoint streams a single JSON object with a fixed upper bound, so the response can end while the simulator keeps writing.

## Scores and predictions

`app/cricket.py` is the scoring engine. The UI displays `legalBalls // 6` completed overs and `legalBalls % 6` balls in the unfinished over. The run rate is `6 × runs / legalBalls`, with zero before the first legal delivery. A wide and a no-ball each add one extra to the team and bowler without advancing the legal ball count. The simulator models a no-ball with no runs off the bat, followed by a free hit. Wides preserve the free hit. This simplified model excludes byes, run-outs, reviews and rain adjustments.

Odd runs rotate the strike. A completed over also swaps ends. Ten wickets, 120 legal balls or reaching the target end an innings. The next attempt opens the chase or a fresh game. The first and second innings have IDs 1 and 2, the next game has 3 and 4, and so on.

`nextPrediction` identifies the one eligible over. After any attempt, including an opening wide, users can select the following over. A unique constraint on user, innings and over prevents two picks even under concurrent submissions. The Python transaction rechecks eligibility under the same write lock as the simulator. On the last ball, bucket distance 0, 1 or 2 pays 10, 3 or 0 points. A shortened final over settles on the runs actually scored. Future picks for abandoned overs are void. The leaderboard is cumulative across games.

## Authentication and fan chat

* Python uses salted Argon2id password hashes. The Worker uses Web Crypto PBKDF2-SHA256 with random salts. Both issue random opaque bearer tokens and store only token digests with a seven-day expiry. Role checks read the database. A signup payload cannot choose a role.
* The browser retains the bearer session in session storage. The offline score cache excludes chat, accounts, passwords and bearer credentials. The service worker caches a fixed list of app assets.
* The Python server runs authentication hashing off the event loop with bounded concurrency. A production deployment should enforce per-IP request limits and payload limits at the gateway as well.
* Both backends enforce the chat limit using accepted messages in a rolling ten-second window. The final count and insert are atomic. A model check runs outside a database write lock. A rejected message is never published. The UI escapes fan-supplied names and text.
* Python sends optional Web Push messages to allowlisted notification providers, disables redirects and removes expired subscriptions. Foreground-only alerts remain available without push keys.

## Keeping AI grounded

The model has no SQL access. Application code owns all numbers, names, targets and points.

| Feature | Model input and allowed output | Failure behaviour |
| --- | --- | --- |
| Commentary | Each delivery has three accurate leads and three optional endings including a score or over total. Gemini returns one allowed composition per record. A later `commentary` event updates the original sequence. | Keep the immediately available line. |
| Match questions | A full-question grammar identifies a supported statistic. The application computes the answer from one snapshot. A model may choose one related supporting fact from a small allowed set. | Unknown intents receive a refusal. Invalid model output cannot change the primary answer. |
| Innings highlights | Six verified facts. A valid response has three distinct, in-range integer IDs. | Show the first three grounded facts. |
| Chat | Untrusted message text following the explicit abuse filter. The provider can allow or block. | An unavailable configured moderator fails closed. Without a key the fallback uses a local Naive Bayes classifier trained on synthetic fan chat. |

The finite set of supported questions is intentional. The service can report the current score, top scorer, batting pair, bowler, boundaries, partnership, wickets, extras, recent over, target and required rate. It refuses unsupported history, personal questions, forecasts and instructions to fabricate a score. The top scorer is for the current innings, including dismissed batters. Ties return all joint leaders.

The Worker uses a server-only Gemini API key. It calls the fixed Google generateContent endpoint with structured output types. There is no generic public prompt endpoint. The application validates every output before applying it. A caller can inspect operational states at `/api/ai/status`. This endpoint never returns prompts, key material or provider errors.

A new delivery goes to each socket before any model call. The Worker batches up to 32 records of the repeating simulation, each with its own facts and choices. Gemini returns indices 0–8. The server combines a lead with an optional ending, inserting only the names and statistics from that record. The original prepared commentary remains available immediately. Late results update the existing sequence. Stored results are reused across identical cycles. This avoids a paid-scale request volume for the free demo. The random Python simulator instead caches a style per outcome and renders each new delivery from its own values.

A conditional write in D1 elects one producer per batch or completed innings for 65 seconds. Successful results are stored in `ai_artifacts`. Change the artifact version when changing the simulation. AI task counters in `ai_usage` bound requests across isolates. Google can apply tighter per-project quotas. A quota or credential failure pauses that task for a minute. Without an approved chat decision the message stays unpublished. Explicit abuse and local risk checks run before Gemini. The server filters likely contact details and keys. No automatic filter can catch all private text.

All questions must first match a supported intent. The server supplies the answer from that sequence with an allowlist of optional evidence. Only the selected evidence ID can change what the fan sees. The model never writes the final numeric text. The labels `answerSource`, `commentarySource`, `summarySource` and `moderationSource` distinguish validated model decisions from local behaviour.

## What runs on the public link

`tools/build_edge.py` calls the same Python engine to score a reproducible 249-delivery cycle. It packages the state after each delivery, allowed facts, commentary, moderation weights and static assets into a Worker. `edge/worker.mjs` handles the endpoints. `edge/gemini.mjs` provides the Gemini integration. Apply the D1 schema migrations `edge/0001.sql` and `edge/0002.sql` in order.

The server computes the current sequence from a persisted epoch, a 2,450 ms interval and any admin advances. For a sequence `s`, the immutable delivery index is `(s - 1) mod 249`. D1 stores each sequence, its frame index, timestamp and any provider choice. The clock keeps progressing without a permanently running process. When idle, missing rows are materialised in batches on the next request. The stable mapping permits exact replay during backfill. Changing the tape requires a new version or new database to preserve old history.

Each socket replays through a fixed cursor and then releases due deliveries on the same clock. This also closes a race where a tick falls during replay. Socket timers operate independently of chat queries and model calls. Chat uses periodic D1 reads and WebSocket delivery. The Worker stores awards with a settlement sequence, filters them from rankings until the over ends and checks the pick deadline with database time inside the insert. The Worker admin route advances the clock by one delivery. The Python variant additionally accepts a test outcome.

This hosted simulation repeats after each match. It is predictable to someone who inspects the source. It is intended for a non-monetary demo. The Python version produces new outcomes. Both versions deliver the same client experience, with two exceptions. The public demo uses connected-page alerts, and its match state, users and rankings are independent from any local Python database.

## What breaks first at 100,000 fans?

The likely bottlenecks are network fan-out, slow sockets, per-connection D1 chat queries and reconnect bursts. A 3 KB frame sent to 100,000 clients is about 300 MB per ball, or 120 MB/s at a 2.5 second interval before transport overhead. These are planning estimates. The load test used 50 clients.

1. Replace per-socket polling with one room subscription per gateway. Pre-encode each message once and broadcast compact deltas. Keep full snapshots at connection time and regular checkpoints.
2. Partition gateways by match and region, with bounded send buffers, heartbeat metrics and reconnect jitter. Serve replay from a durable ordered log and cached checkpoints.
3. Replace the host-local SQLite writer with a transactional primary such as Postgres and an outbox. Use a fenced leader per match, and keep Redis pub/sub for low-latency notifications. The two-process demo shares a single local disk and cannot scale to separate machines using SQLite WAL.
4. Make AI and push jobs durable and idempotent by match and sequence. Cap moderation spend, add multilingual evaluation, and cache identical fact queries by snapshot.
5. Measure missed sequence IDs, server commit time, client receipt percentiles, queue depth, reconnect duration, Redis lag, moderation latency and database write contention. Add regional probes and alerts before promising an uptime target.

