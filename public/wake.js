// The free game server falls asleep when nobody plays and needs up to a minute to start.
// This runs before the game code, so the server starts while the materials are still loading.
import { SERVER_URL } from './config.js';

const load = window.__load;
const base = (new URLSearchParams(location.search).get('server') || SERVER_URL || location.origin).replace(/^ws/, 'http').replace(/\/+$/, '');
const GIVE_UP = 150000;
load.server = { up: false, failed: false, at: Date.now() };

async function wake() {
  while (Date.now() - load.server.at < GIVE_UP) {
    try {
      // a sleeping server holds the request until it is up
      const res = await fetch(`${base}/rooms`, { cache: 'no-store', signal: AbortSignal.timeout(70000) });
      if (res.ok) { load.server.up = true; load.step('server'); return; }
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
  load.server.failed = true;
  load.emit();
}
wake();
