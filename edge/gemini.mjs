// Concatenated into the Worker by tools/build_edge.py. No key is bundled.
const GEM_MODEL = 'gemini-3.5-flash-lite';
const GEM_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/' + GEM_MODEL + ':generateContent';
const BATCH = 32;
const numbers = { type: 'ARRAY', items: { type: 'INTEGER' } };
const scalar = (values) => ({ type: 'STRING', enum: values });
const artifactId = (i) => 'v1:lines:' + Math.floor(i / BATCH);
const summaryId = (s) => 'v1:summary:' + s.team;
const artifacts = new Map();
let hydratedAt = 0;
async function hydrate(env) {
  if (!env.GEMINI_API_KEY || Date.now() - hydratedAt < 12000) return;
  const items = await rows(env, 'SELECT id,content FROM ai_artifacts WHERE content IS NOT NULL');
  for (const item of items) artifacts.set(item.id, JSON.parse(item.content));
  hydratedAt = Date.now();
}
const getLine = (seq) => {
  const i = (seq - 1) % N;
  return artifacts.get(artifactId(i))?.[i % BATCH];
};

// Each task has a bounded request budget across isolates. Store operational
// state, never questions, unapproved chats, provider payloads or credentials.
async function gemini(env, feature, instruction, input, schema, validate) {
  if (!env.GEMINI_API_KEY) return null;
  const now = Date.now(),
    minute = Math.floor(now / 60000);
  const limit = { commentary: 4, summary: 2, moderation: 12, ask: 10 }[feature];
  const accepted = await one(
    env,
    `INSERT INTO ai_usage(feature,minute,requests,state,updated)
    VALUES(?,?,1,'pending',?) ON CONFLICT(feature) DO UPDATE SET
    requests=CASE WHEN minute=excluded.minute THEN requests+1 ELSE 1 END,
    minute=excluded.minute,updated=excluded.updated
    WHERE (minute<>excluded.minute OR requests<?)
    AND (state NOT IN ('quota','credentials') OR updated<=excluded.updated-60000)
    RETURNING feature`,
    feature,
    minute,
    now,
    limit,
  );
  if (!accepted) return null;
  let state = 'unavailable',
    result = null;
  try {
    const background = feature === 'commentary' || feature === 'summary';
    const res = await fetch(GEM_URL, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(background ? 16000 : 9500),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          maxOutputTokens: background ? 1500 : 384,
        },
      }),
    });
    if (!res.ok) {
      state =
        res.status === 429
          ? 'quota'
          : [401, 403].includes(res.status)
            ? 'credentials'
            : 'http_' + res.status;
    } else {
      const payload = await res.json();
      const candidate = payload.candidates?.[0];
      state = 'invalid';
      if (candidate?.finishReason === 'STOP') {
        const body = candidate.content.parts
          .filter((p) => !p.thought)
          .map((p) => p.text)
          .join('');
        const value = JSON.parse(body);
        if (validate(value)) {
          result = value;
          state = 'ok';
        }
      } else if (
        feature === 'moderation' &&
        (candidate?.finishReason === 'SAFETY' || payload.promptFeedback?.blockReason)
      ) {
        result = 'BLOCK';
        state = 'blocked';
      }
    }
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') state = 'timeout';
  }
  await sql(
    env,
    'UPDATE ai_usage SET state=?,updated=? WHERE feature=?',
    state,
    Date.now(),
    feature,
  ).run();
  return result;
}

// D1 grants only one producer a lease. A failed request can be retried
// after the lease expires, and repeated cycles reuse the exact same choices.
async function produce(env, id, generate) {
  if (artifacts.has(id)) return;
  const now = Date.now();
  const won = await one(
    env,
    `INSERT INTO ai_artifacts(id,retry_at) VALUES(?,?)
    ON CONFLICT(id) DO UPDATE SET retry_at=excluded.retry_at
    WHERE content IS NULL AND retry_at<=? RETURNING id`,
    id,
    now + 65000,
    now,
  );
  if (!won) return;
  const content = await generate();
  if (!content) return;
  await sql(
    env,
    'UPDATE ai_artifacts SET content=?, retry_at=0 WHERE id=?',
    JSON.stringify(content),
    id,
  ).run();
  artifacts.set(id, content);
}

// A code describes a complete line using two independently chosen clauses.
// Both clauses are tied to this delivery, even if the model mixes up records.
function compose(row, code) {
  const { team, score, overRuns, over } = row.ball;
  const endings = [
    '',
    ' ' + team + ' ' + score.runs + '/' + score.wickets + '.',
    ' Over ' + over + ' so far — ' + overRuns + ' ' + (overRuns === 1 ? 'run' : 'runs') + '.',
  ];
  return row.lines[code % 3] + endings[Math.floor(code / 3)];
}
async function enrichGemini(env, seq) {
  await hydrate(env);
  let i = (seq - 1) % N;
  // Catch up earlier, already-played groups after a quiet period. Only the
  // owner of a newly materialised delivery starts work, never a replay client.
  if (seq > N && seq % 11 === 0 && artifacts.has(artifactId(i))) {
    for (let distance = BATCH; distance < N; distance += BATCH) {
      const earlier = (i - distance + N) % N;
      if (!artifacts.has(artifactId(earlier))) {
        i = earlier;
        break;
      }
    }
  }
  const start = i - (i % BATCH);
  const generateLines = produce(env, artifactId(i), async () => {
    const group = TAPE.slice(start, start + BATCH);
    const input = group.map(({ ball, lines }) => {
      const { batter, bowler, team, outcome, score, overRuns, ball: number } = ball;
      return { batter, bowler, team, outcome, score, overRuns, number, lines };
    });
    const codes = await gemini(
      env,
      'commentary',
      'Compose one short cricket commentary line independently per delivery. Use only its own record. For each choose lead 0, 1, or 2 from lines, and ending 0 (none), 1 (team score), or 2 (over total). Choose variety, favour scores after wickets and milestones. Return a JSON array of exactly ' +
        group.length +
        ' integers in input order, each equal to lead + 3 * ending, in 0 through 8.',
      input,
      numbers,
      (values) =>
        Array.isArray(values) &&
        values.length === group.length &&
        values.every((n) => Number.isInteger(n) && n >= 0 && n <= 8),
    );
    return codes && codes.map((code, index) => compose(group[index], code));
  });
  const previous = snapshot(seq).previous;
  if (!previous) return generateLines;
  const s = previous.score;
  const options = TAPE[(s.seq - 1) % N].highlights;
  const generateSummary = produce(env, summaryId(s), async () => {
    const ids = await gemini(
      env,
      'summary',
      'Summarise the completed innings with exactly three highlights, most important first. Select the final team total, a key performance and one other important fact or result. Return only three distinct zero-based indices into the supplied facts.',
      options,
      numbers,
      (v) =>
        Array.isArray(v) &&
        v.length === 3 &&
        new Set(v).size === 3 &&
        v.every((k) => Number.isInteger(k) && k >= 0 && k < options.length),
    );
    return ids && ids.map((k) => options[k]);
  });
  await Promise.all([generateLines, generateSummary]);
}
async function aiStatus(env) {
  if (!env.GEMINI_API_KEY)
    return json({
      configured: !!env.LLM_API_KEY,
      provider: env.LLM_API_KEY ? 'openai-compatible' : 'local',
    });
  const log = await rows(env, 'SELECT feature,state,updated FROM ai_usage');
  const features = Object.fromEntries(
    log.map((r) => [r.feature, { state: r.state, updated: r.updated }]),
  );
  await hydrate(env);
  const count = [...artifacts]
    .filter(([id]) => id.startsWith('v1:lines:'))
    .reduce((a, [, v]) => a + v.length, 0);
  return json({
    configured: true,
    provider: 'Gemini',
    model: GEM_MODEL,
    features,
    commentaryFrames: count,
    cycleFrames: N,
  });
}

// Keep personal details out of free-tier prompts. Only known scorecard
// intents are eligible for Q&A. No profile, email, bearer or chat history.
const privateText = (v) =>
  /@|https?:\/\/|www\.|(?:\d[\s().-]*){7}|(?:AQ\.|AIza|sk-)[A-Za-z0-9_-]{12,}/i.test(v);
const canUseFreeApi = (req) => {
  const country = req.headers.get('x-vercel-ip-country') || req.cf?.country;
  return !'AT BE BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE CH GB'
    .split(' ')
    .includes(country);
};
