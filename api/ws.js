import { createRelay } from '../lib/relay.js';

// The public match feed is read-only. Writes use the authenticated HTTP routes.
export default createRelay('wss://krikbuzz-live-t20-a79c.nimbleturnip2048.chatgpt.site/ws');
