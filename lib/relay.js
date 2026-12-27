import { createServer } from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';

// A plain external HTTP rewrite does not preserve the WebSocket upgrade.
// Keep replay and live frames on a single ordered stream from the match server.
export function createRelay(endpoint) {
  const server = createServer((req, res) => {
    res.writeHead(426, { Upgrade: 'websocket', 'Cache-Control': 'no-store' });
    res.end('WebSocket upgrade required.');
  });
  const fans = new WebSocketServer({ server, maxPayload: 1024, clientTracking: false });
  fans.on('connection', (fan, req) => {
    fan.on('error', () => fan.terminate());
    const query = new URL(req.url, 'http://localhost').searchParams;
    const since = Number(query.get('since') || 0);
    if (query.get('matchId') !== 'demo' || !Number.isSafeInteger(since) || since < 0) {
      fan.close(1008, 'Invalid match or cursor');
      return;
    }

    // Never forward a browser's credentials, destination or unrelated parameters.
    const url = new URL(endpoint);
    url.searchParams.set('matchId', 'demo');
    url.searchParams.set('since', String(since));
    const source = new WebSocket(url, {
      handshakeTimeout: 9000,
      perMessageDeflate: false,
      maxPayload: 1024 * 1024,
    });
    fan.once('close', () => source.terminate());
    source.on('error', () => fan.close(1011, 'Match feed unavailable'));
    source.once('close', (code) => {
      if (code === 1008) fan.close(1008, 'Invalid cursor');
      else fan.close(1012, 'Reconnect with the last sequence');
    });
    source.on('message', (frame, binary) => {
      if (fan.readyState !== WebSocket.OPEN) return;
      // Bound queued writes during a long replay to a slow phone.
      fan.send(frame, { binary }, (error) => {
        if (error) fan.terminate();
        else if (source.isPaused && fan.bufferedAmount < 256 * 1024) source.resume();
      });
      if (fan.bufferedAmount > 1024 * 1024) source.pause();
    });
  });
  return server;
}
