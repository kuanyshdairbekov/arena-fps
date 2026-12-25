// The first thing the game page runs: tells the loading screen that the code has arrived.

// Loading screen (menu.js): report a finished stage, then give the page a moment to draw it
const stage = (k) => { window.__load?.step(k); return new Promise((r) => setTimeout(r, 20)); };
await stage('code');

export { stage };
