// Bot navigation graphs, one per map, kept in files.
// Building a graph walks every step of the map with the real movement code and takes seconds
// (much longer on a small server), so it is done once: `npm install` runs scripts/bake-nav.js,
// and the server only reads the result, and only when the first bot of a map appears.
// A file is used only while the maps and the movement code it was built from are unchanged.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MAPS, PLAYER, leafBox, liftBox } from './public/map.js';
import { buildNav, packNav, unpackNav } from './nav.js';
import { trackAt } from './public/train.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(__dirname, '.nav-cache');

// Everything a graph depends on: the map files, the movement code and the builder itself
let stamp = null;
function sourceStamp() {
  if (stamp) return stamp;
  const h = crypto.createHash('sha1');
  const pub = path.join(__dirname, 'public');
  const files = fs.readdirSync(pub).filter((f) => /^map.*\.js$/.test(f) || f === 'physics.js').sort().map((f) => path.join(pub, f));
  for (const f of [...files, path.join(__dirname, 'nav.js'), fileURLToPath(import.meta.url)]) h.update(fs.readFileSync(f));
  return (stamp = h.digest('hex'));
}

function build(id) {
  const M = MAPS[id];
  const nav = buildNav(M.boxes.concat((M.lifts || []).map(liftBox)), M.bounds, { pads: M.pads, lifts: M.lifts });
  // where trains run, bots would rather go round: a step onto the track costs three times its length
  for (const n of nav.nodes) for (const e of n.edges) { const to = nav.nodes[e.to]; if (trackAt(M.trains, to.x, to.y, to.z)) e.cost *= 3; }
  // Closed doors don't count (bots open them on the way), but an open leaf sticks out into the
  // room, so steps through the place where it ends up are left out.
  const leaves = M.doors.flatMap((d) => d.leaves.map((l) => leafBox(l, true))), R = PLAYER.radius + 0.03;
  const hitsLeaf = (a, b) => leaves.some((l) => {
    if (Math.min(a.y, b.y) > l.maxY) return false;
    for (let k = 0; k <= 1; k += 0.1) {
      const x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
      if (x + R > l.minX && x - R < l.maxX && z + R > l.minZ && z - R < l.maxZ) return true;
    }
    return false;
  });
  if (leaves.length) for (const n of nav.nodes) n.edges = n.edges.filter((e) => !hitsLeaf(n, nav.nodes[e.to]));
  return nav;
}

const fileOf = (id) => path.join(DIR, `${id}.json`);
function read(id) {
  try {
    const d = JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
    return d.stamp === sourceStamp() ? unpackNav(d) : null;
  } catch { return null; } // no file yet, or a broken one: build again
}
function write(id, nav) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${fileOf(id)}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ stamp: sourceStamp(), ...packNav(nav) }));
    fs.renameSync(tmp, fileOf(id));
  } catch (e) { console.log(`Nav graph [${id}]: not saved (${e.message})`); }
}

// Makes sure the file of a map is there and current; true when it had to be built
export function bakeNav(id) {
  if (read(id)) return false;
  write(id, build(id));
  return true;
}

const navs = {};
export function navFor(id) {
  if (!navs[id]) {
    const t = Date.now();
    let nav = read(id);
    const how = nav ? 'read' : 'built';
    if (!nav) { nav = build(id); write(id, nav); }
    // points a bot can walk to from a spawn (roaming goals that make sense)
    const ROAM = nav.reachableFrom(nav.nearest(MAPS[id].spawns[0]));
    console.log(`Nav graph [${id}]: ${nav.nodes.length} points, ${ROAM.length} reachable (${how} in ${Date.now() - t} ms)`);
    navs[id] = { nav, ROAM };
  }
  return navs[id];
}
