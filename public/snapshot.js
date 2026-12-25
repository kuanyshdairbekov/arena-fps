// Reading the server's snapshots (the server writes them at the end of its loop in server.js).
// Where everybody is and looks comes every tick as bare numbers: m.ps = [[id, x, y, z, yaw, pitch], ...],
// or just [id] for somebody dead or standing still. The rest about a player (name n, weapon w,
// health hp, alive a, kills k, deaths d, grenades g, ping r, crouch c, bot b, character ch, side tm,
// effects f) comes in m.m only when it changes, so the reader keeps it in a roster between snapshots.

// roster: Map id -> player, kept by the caller for the life of one connection.
// Returns the players of this snapshot (the roster's own objects, with p, y and pi up to date),
// with `.unknown` set when the server named somebody the roster has never heard of: then the
// caller should ask for everything again with { t: 'resync' }.
export function readSnap(roster, m) {
  for (const d of m.m || []) {
    const o = roster.get(d.id);
    if (o) Object.assign(o, d); else roster.set(d.id, { ...d });
  }
  const players = [];
  players.unknown = false;
  for (const a of m.ps) {
    const o = roster.get(a[0]);
    if (!o) { players.unknown = true; continue; }
    if (a.length > 1) { o.p = [a[1], a[2], a[3]]; o.y = a[4]; o.pi = a[5]; }
    players.push(o);
  }
  if (roster.size > players.length) { // somebody left
    const here = new Set(m.ps.map((a) => a[0]));
    for (const id of roster.keys()) if (!here.has(id)) roster.delete(id);
  }
  return players;
}
