// Set --live to send ONLY synthetic match facts and sample text to Google.
// The database stays in memory. No test account or message reaches the public site.
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../dist/worker.mjs';

const live = process.argv.includes('--live');
const db = new DatabaseSync(':memory:');
for (const path of ['edge/0001.sql', 'edge/0002.sql']) db.exec(readFileSync(path, 'utf8'));
const env = {
  GEMINI_API_KEY: live ? process.env.GEMINI_API_KEY?.trim() : 'mock-secret',
  DB: {
    prepare(q) {
      return {
        bind(...args) {
          const st = db.prepare(q);
          return {
            first: async () => st.get(...args),
            all: async () => ({ results: st.all(...args) }),
            run: async () => ({ meta: st.run(...args) }),
          };
        },
      };
    },
  },
};
assert.ok(env.GEMINI_API_KEY, 'Set GEMINI_API_KEY before running a live test');
const calls = [];
let policy = 'ALLOW',
  bad = false,
  quota = false;
if (!live)
  globalThis.fetch = async (url, opts) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    assert.equal(opts.headers['x-goog-api-key'], 'mock-secret');
    assert.doesNotMatch(opts.body, /mock-secret|fan@|sample password|Bearer/);
    const prompt = JSON.parse(opts.body);
    const input = JSON.parse(prompt.contents[0].parts[0].text);
    calls.push(input);
    if (quota) return new Response('', { status: 429 });
    const value = bad
      ? 'invade with 999 runs'
      : Array.isArray(input)
        ? typeof input[0] === 'string'
          ? [0, 1, 5]
          : input.map(() => 4)
        : input.question
          ? 'score'
          : policy;
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }],
    });
  };
let token;
const pending = [];
async function run(path, body, status = 200) {
  const r = await worker.fetch(
    new Request('https://demo.test/api/' + path, {
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify(body),
      headers: token ? { authorization: 'Bearer ' + token } : {},
    }),
    env,
    { waitUntil: (p) => pending.push(p) },
  );
  if (live && r.status !== status)
    console.log('Task status', db.prepare('SELECT feature,state FROM ai_usage').all());
  assert.equal(r.status, status, path + ' returned ' + r.status);
  const text = await r.text();
  assert(!text.includes(env.GEMINI_API_KEY));
  return JSON.parse(text);
}
const root = 'matches/demo';
const drain = async () => Promise.all(pending.splice(0));
db.prepare('INSERT INTO clock VALUES(1,?,0)').run(Date.now() - 147 * 2450);
const start = await run(root);
assert.equal(start.aiProvider, 'Gemini');
await drain();
const enriched = await run(root);
console.log('Gemini status', JSON.stringify(await run('ai/status')));
const observed = enriched.balls.find((b) => b.seq === start.match.seq);
assert.equal(observed.commentarySource, 'gemini');
assert.equal(enriched.match.previous.summarySource, 'gemini');
assert.equal(enriched.match.previous.highlights.length, 3);
assert.equal(new Set(enriched.match.previous.highlights).size, 3);
const history = await run(root + '/balls?since=' + (start.match.seq-1));
assert.equal(
  history.balls[0].commentary,
  observed.commentary,
);
await drain();
if (!live) assert.equal(calls.length, 2, 'cached artifacts should not call the provider again');
const reply = await run(root + '/ask', { question: 'Who is the top scorer?' });
assert.equal(reply.answerSource, 'gemini');
assert.match(reply.answer, /Top score/);
const count = calls.length;
assert.equal(
  (await run(root + '/ask', { question: 'Tell me the weather tomorrow' })).answerSource,
  'refusal',
);
assert.equal(count, calls.length);
await run(root + '/chat', { text: 'Great shot' }, 401);
const account = await run('auth/signup', {
  name: 'Test',
  email: 'fan@example.com',
  password: 'sample password',
});
token = account.token;
assert.equal(
  (await run(root + '/chat', { text: 'What a lovely cover drive!' })).moderationSource,
  'gemini',
);
await run(root + '/chat', { text: 'Please call 9012345678' }, 422);
await run(root + '/chat', { text: 'You idiot' }, 422);
if (!live) {
  policy = 'BLOCK';
  await run(root + '/chat', { text: 'Test of blocked output' }, 422);
  bad = true;
  await run(root + '/chat', { text: 'Another review test' }, 503);
  const safe = await run(root + '/ask', { question: 'Who is the top scorer?' });
  assert.equal(safe.answerSource, 'scorecard');
  assert.doesNotMatch(safe.answer, /999/);
  db.exec('UPDATE clock SET epoch=epoch-100000');
  await run(root);
  await drain();
  assert.equal((await run(root)).balls.at(-1).commentarySource, 'prepared');
  quota = true;
  assert.equal((await run(root + '/ask', { question: 'Run rate?' })).answerSource, 'scorecard');
  const before = calls.length;
  await run(root + '/ask', { question: 'Run rate?' });
  assert.equal(calls.length, before, 'cooldown after a quota response');
}
await drain();
console.log(
  live ? 'Google Gemini live smoke tests passed' : 'Gemini guardrails passed',
  JSON.stringify(await run('ai/status')),
);
