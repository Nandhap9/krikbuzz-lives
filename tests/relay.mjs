import { once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { createRelay } from '../lib/relay.js';

test('Vercel relay preserves replay, sync, live order and cleans up', { timeout: 5000 }, async (t) => {
  const source = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(source, 'listening');
  const relay = createRelay('ws://127.0.0.1:' + source.address().port + '/ws');
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = 'ws://127.0.0.1:' + relay.address().port + '/ws';
  const client = new WebSocket(url + '?since=40&matchId=demo&ignore=1', {
    headers: { Authorization: 'Bearer dummy', Cookie: 'test=1' },
  });
  t.after(() => {
    client.terminate();
    for (const peer of source.clients) peer.terminate();
    source.close();
    relay.close();
  });
  const [peer, request] = await once(source, 'connection');
  assert.equal(request.url, '/ws?matchId=demo&since=40');
  assert.equal(request.headers.authorization, undefined);
  assert.equal(request.headers.cookie, undefined);
  const frames = [
    { type: 'ball', seq: 41 },
    { type: 'sync' },
    { type: 'ball', seq: 42 },
    { type: 'chat', message: { text: 'Great ball!' } },
  ];
  for (const frame of frames) {
    const received = once(client, 'message');
    peer.send(JSON.stringify(frame));
    const [data, binary] = await received;
    assert.equal(binary, false);
    assert.deepEqual(JSON.parse(data), frame);
  }
  const closed = once(peer, 'close');
  client.close();
  await closed;
  for (const params of ['matchId=other', 'matchId=demo&since=-1', 'matchId=demo&since=1.5']) {
    const bad = new WebSocket(url + '?' + params);
    assert.equal((await once(bad, 'close'))[0], 1008);
  }
  assert.equal(source.clients.size, 0);
  const future = new WebSocket(url + '?matchId=demo&since=10000');
  const end = once(future, 'close');
  const [feed] = await once(source, 'connection');
  feed.close(1008, 'Invalid cursor');
  assert.equal((await end)[0], 1008);
});
