// No remote services needed. This adapter exercises the production D1 statements on SQLite.
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../dist/worker.mjs';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync('edge/0001.sql', 'utf8'));
db.exec(readFileSync('edge/0002.sql', 'utf8'));
const env = {
  DB: {
    prepare(query) {
      return {
        bind(...args) {
          const st = db.prepare(query);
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
let token;
async function test(path, body, status = 200) {
  const tasks = [];
  const r = await worker.fetch(
    new Request('https://example.test/api/' + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    }),
    env,
    { waitUntil: (p) => tasks.push(p) },
  );
  await Promise.all(tasks);
  const data = await r.json();
  assert.equal(r.status, status, JSON.stringify(data).slice(0, 220));
  return data;
}
const base = 'matches/demo';
assert.deepEqual(await test('health'), { status: 'ok' });
const { match, balls } = await test(base);
assert.equal(balls.length, match.seq);
assert.equal(balls.at(-1).score.runs, match.score.runs);
assert.equal((await test(base + '/balls?since=48')).balls[0].seq, 49);
assert.match((await test(base + '/ask', { question: "Who's the top scorer?" })).answer, /43 runs/);
assert.match(
  (await test(base + '/ask', { question: 'How many children does he have?' })).answer,
  /can't/,
);
const account = { email: 'fan@example.com', password: 'A sample password', name: 'Fan', role: 'admin' };
const signed = await test('auth/signup', account);
assert.equal(signed.user.role, 'fan');
token = (await test('auth/login', account)).token;
await test(base + '/simulate', {}, 403);
await test(base + '/chat', { text: 'You idiot!' }, 422);
for (let i = 0; i < 5; i++) await test(base + '/chat', { text: 'Good game' });
await test(base + '/chat', { text: 'Too quick' }, 429);
assert.equal((await test(base + '/chat')).messages.length, 5);
const pick = { ...match.nextPrediction, bucket: '6-10' };
await test(base + '/predictions', pick);
await test(base + '/predictions', pick, 409);
const before = await test(base + '/predictions');
assert.equal(before.predictions[0].points, null);
db.exec('UPDATE clock SET epoch=epoch-200000');
await test(base + '/predictions', pick, 409);
assert.equal((await test(base + '/leaderboard')).leaderboard.length, 1);
const chase = await test(base);
assert.equal(chase.match.innings, 2);
assert.equal(chase.match.previous.highlights.length, 3);
db.exec('UPDATE clock SET epoch=epoch-550000');
const loop = await test(base);
assert.ok(loop.match.innings >= 3);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM balls').get().n, loop.match.seq);
await test('auth/logout', {});
await test(base + '/chat', { text: 'Hey' }, 401);
console.log('Worker contract OK: auth, replay, picks, rankings, chat, ask and innings loop.');
