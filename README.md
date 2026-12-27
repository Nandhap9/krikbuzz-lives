# Krikbuzz Live

[Open the match centre](https://krikbuzz-lives.vercel.app/) · [Direct match server](https://krikbuzz-live-t20-a79c.nimbleturnip2048.chatgpt.site/) · [Architecture and interview notes](ARCHITECTURE.md) · [Repository](https://github.com/Nandhap9/krikbuzz-lives)

Follow a simulated India vs Australia T20. Each delivery updates the scoreboard, commentary and scorecard. Fans can call the next over, follow the points table, ask a match question or chat. A match takes roughly ten minutes, then the next game starts automatically.

## Try it

1. Watch the over strip. A wide or no-ball adds a run without consuming a legal delivery.
2. Open **Scorecard** and compare the highest batting total with **Ask the match** → **Who's the top scorer?** Try asking about tomorrow's weather to see a refusal.
3. Sign up with a display name, an email and a new password of at least eight characters. Use test details for the demo. There is no email verification or password recovery. Names, messages and rankings are public. Please do not post personal information.
4. Pick a range and press **Lock prediction** while the preceding over is in progress. The leaderboard updates after the predicted over ends. The account button shows recent picks.
5. Turn off the network briefly, then reconnect. The last saved score remains visible, and the client sends its last sequence number. Visit once online before testing offline mode.
6. Use the microphone in a supported browser. The browser handles speech recognition and may use its own network service. The bell enables optional wicket notifications.

## Run the complete Python app

Use Python 3.12. The web assets, font and icons are included. Node is optional for the alternative Worker build and its tests.

**Windows** — Extract the ZIP. Open the project folder and double-click `start-windows.cmd`. It creates a virtual environment, installs the packages and starts the server. Open [localhost](http://127.0.0.1:8000/). Keep the window open and press Ctrl+C to stop.

For manual setup in PowerShell, run these commands from the project folder.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws websockets-sansio
```

**Linux or macOS**

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws websockets-sansio
```

The live view is served by the web server. Opening the root HTML file directly redirects to the hosted demo. The local database is created at `data/live.sqlite3`. Its users, sessions, deliveries and picks survive restarts. No real accounts, secrets, database files or virtual environments are included.

## Runtime configuration

Copy `.env.example` to `.env` for optional features. The following commands assume your virtual environment is active. On Windows you can also replace `python` with `.\.venv\Scripts\python.exe`.

| Setting | Purpose |
| --- | --- |
| `DB_PATH` | Writable persistent SQLite file. Use a local disk. |
| `REDIS_URL` | Optional Redis pub/sub for two processes sharing the same SQLite file. |
| `GEMINI_API_KEY` | Server-only Google AI Studio key for Gemini 3.5 Flash-Lite. Takes priority when set. |
| `LLM_API_KEY` | Optional alternative provider when Gemini is disabled. |
| `LLM_BASE_URL` and `LLM_MODEL` | Defaults target the [Groq OpenAI-compatible API](https://console.groq.com/docs/openai) and `llama-3.1-8b-instant`. Set both when using another compatible provider. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` | Python Web Push. Generate a fresh key pair with `python -m app.push`. Use a contact URI such as `mailto:admin@example.org` for the subject. Keep the private key secret. |

### Gemini setup

The hosted demo uses [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) on the match Worker. Vercel forwards API and WebSocket traffic. [Check the current AI status](https://krikbuzz-lives.vercel.app/api/ai/status). A configured key by itself does not verify a successful model call. Each feature appears there after first use. The live client credits Gemini only when a validated result was used.

For a private local test, copy `.env.example` to `.env`, set `GEMINI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey) and restart the Python server. Use a project on the free tier without billing for a no-charge demo. The shipped ZIP contains no credentials. Keep keys out of screenshots, Git history and browser code.

For your own Worker deployment, set `GEMINI_API_KEY` as an encrypted runtime secret on the Worker before deploying. If using Wrangler, run `npx wrangler secret put GEMINI_API_KEY --config edge/wrangler.toml` for your own project and paste the key into the prompt. A Vercel-only environment variable cannot configure a separate Worker. Rotate a disclosed key on the backend, verify it, then revoke the old one in Google AI Studio.

**Data and limits.** This is an adult developer demo. Only use synthetic questions and chat. Google may use free-tier inputs and outputs for product improvement. Public chat can be seen by everyone. Do not submit private or sensitive details. See [Google's terms](https://ai.google.dev/gemini-api/terms) and [your project's limits](https://aistudio.google.com/rate-limit). No billing automatically gets enabled by the code.

Gemini picks factual commentary clauses per delivery, three distinct highlights per innings, a supporting fact for a supported question and a moderation verdict. It cannot set scores. With no key, the demo has prepared commentary, deterministic answers and highlights and a small local text classifier. A model timeout or quota error preserves the score and factual answer. Chat review fails closed with HTTP 503 if an enabled model is unavailable. Review [architecture and guardrails](ARCHITECTURE.md) before the walkthrough.

**Admin.** Run `python -m app.admin admin@example.org` and use an unused address. The command prompts privately for a password. Sign up always creates a fan. No default administrator password exists. In a separate edge deployment, promote only a verified test account by its ID using the owner's D1 console. No role change endpoint is exposed.

## Contract

The demo match ID is `demo`. Mutating fan actions require `Authorization: Bearer <token>`. Reading the score, rankings, chat or asking a question is public.

| Method | Path | Input or result |
| --- | --- | --- |
| GET | `/api/health` | `{"status":"ok"}` |
| GET | `/api/ai/status` | Provider and configuration. The Worker also reports task states and cached commentary coverage. |
| POST | `/api/auth/signup` | `{email,password,name}` → `{token,user}` |
| POST | `/api/auth/login` | `{email,password}` → `{token,user}` |
| POST | `/api/auth/logout` | Revoke the bearer session |
| GET | `/api/matches` | Array of live matches with current `seq` and `nextPrediction` |
| GET | `/api/matches/demo` | Current match, recent balls, chat, rankings and capability flags |
| GET | `/api/matches/demo/balls?since=52` | All balls after 52 at the request snapshot in ascending order |
| WS | `/ws?matchId=demo&since=52` | Ordered replay, one `sync` snapshot and live events |
| POST | `/api/matches/demo/predictions` | `{innings,over,bucket}`. Read the first two values from `nextPrediction`. |
| GET | `/api/matches/demo/predictions` | Signed-in fan's last 12 picks |
| GET | `/api/matches/demo/leaderboard` | `{leaderboard:[...]}`, ranked by points and then exact picks |
| GET, POST | `/api/matches/demo/chat` | Most recent messages, or `{"text":"What a match!"}` |
| POST | `/api/matches/demo/ask` | `{"question":"Who is on strike?"}` → `{answer,seq}` |
| POST | `/api/matches/demo/simulate` | Admin only. Advance one delivery. Python also accepts an optional `outcome` string. |
| POST, DELETE | `/api/matches/demo/push` | Python only. Register or remove a Web Push subscription. |

One-based over numbers and monotonically increasing innings IDs make the same over in different games distinct. For example, over 8 begins at 7.1. Bucket values use ASCII hyphens, `0-5`, `6-10` or `11+`. A correct prediction earns 10, a neighbouring range earns 3, and the remaining range earns 0. Stale or duplicate picks return 409. Five accepted chat messages per rolling ten seconds are allowed. Excess messages return 429 and blocked messages return 422.

## Tests

```sh
python -m pip install -r requirements-test.txt
python -m unittest discover -v
python -m tools.integration
python -m tools.load_test http://127.0.0.1:8000 --clients 50 --balls 8
```

The last command expects an already running server. The integration test starts its own temporary Uvicorn instance. Pass `--redis redis://127.0.0.1:6379` to the integration test to start two service instances against a local Redis. The read-only load test compares the recorded millisecond delivery timestamp to the client's clock. Synchronise clocks before measuring across machines.

## Deployment options

**Vercel.** Deploy from the repository root. `vercel.json` serves the bundled `static/` client, forwards the HTTP API to the existing public Worker and routes `/ws` to a Node.js WebSocket relay in Mumbai. Both hosts share accounts, scores, chat and rankings. The Python app requires a persistent writable disk and a continuous simulator, so Vercel runs only the relay. A connection can end at the function duration limit. The browser automatically reconnects with its last sequence number.

For another match server, change both the HTTP destination in `vercel.json` and the secure WebSocket URL in `api/ws.js` together. Use `npm ci` and `npm test` for the local relay test. After deployment, check [health](https://krikbuzz-lives.vercel.app/api/health) and run `python -m tools.load_test https://krikbuzz-lives.vercel.app --clients 50 --balls 5` to exercise live delivery and replay. Changes to the Worker or its database must be deployed separately.

**Python with persistent storage.** Build using `docker build -t krikbuzz .`. The server honours `PORT`. Mount a writable volume at `/data` owned by UID 10001. Choose an always-on web process with HTTPS, WebSocket upgrades and a health check at `/api/health`. Keep sleeping disabled. For two local replicas plus Redis use a recent Docker Compose and `docker compose up --build`, then `python -m tools.load_test http://127.0.0.1:8000 http://127.0.0.1:8001`. The replicas share a single machine and disk.

**Public demo build.** The same frontend runs on a Worker with D1. It uses an immutable two-innings simulation generated by the Python engine. Read [the implementation differences](ARCHITECTURE.md) before deploying changes. With Python dependencies installed and Node 24 available, build and test it using the following commands.

```sh
python -m tools.build_edge
node tests/edge.mjs
node tests/gemini.mjs
```

The Gemini test mocks Google by default. To run an opt-in live smoke test with isolated in-memory storage, set `GEMINI_API_KEY` in your process environment and run `node tests/gemini.mjs --live`. This sends synthetic prompts to Google and consumes quota.

The output is `dist/worker.mjs`. For a separate Cloudflare deployment, create a D1 database, apply `edge/0001.sql` and `edge/0002.sql` in order once, copy `edge/wrangler.example.toml` to `edge/wrangler.toml` and fill in your own database ID. Bind the database as `DB`. Publish with your own Wrangler account. Set any provider key as a secret. Rebuild and redeploy the Worker after changing the client or engine. GitHub Pages serves only the link to the public service. It cannot run the WebSocket server.

## Credits and scope

Krikbuzz Live is a simulated cricket project built with AI assistance. No scores represent a real fixture. The stadium backdrop is AI-generated. Inter is bundled under the [SIL Open Font License](static/Inter-LICENSE.txt). The local classifier uses a small synthetic corpus and can miss abuse or flag benign messages. This demo is designed for interview and development use. See [verification notes](VERIFICATION.md) for the tested scope and limitations.

