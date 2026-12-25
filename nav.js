// Navigation graph for bots, generated from the map at startup.
// Walkable points are sampled on a 1 m grid on every surface a player fits on;
// two neighbouring points are linked only if walking between them with the real
// movement code (steps, stairs, drops) actually gets there.

import { hitWorld, stepPlayer, touchPad, PAD_R } from './public/physics.js';

const CELL = 4;

// pads and lifts (see map.js) become extra links: a pad throws a bot to where it lands, a lift
// carries it from the platform to the floor above. `solids` must hold the lifts at rest.
export function buildNav(solids, bounds, { pads = [], lifts = [] } = {}) {
  // Spatial buckets so each test only looks at nearby boxes
  const buckets = new Map();
  const key = (i, j) => `${i},${j}`;
  for (const b of solids) {
    for (let i = Math.floor(b.minX / CELL); i <= Math.floor(b.maxX / CELL); i++) {
      for (let j = Math.floor(b.minZ / CELL); j <= Math.floor(b.maxZ / CELL); j++) {
        const k = key(i, j);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(b);
      }
    }
  }
  function near(x0, x1, z0, z1) {
    const out = new Set();
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        for (const b of buckets.get(key(i, j)) || []) out.add(b);
      }
    }
    return [...out];
  }

  // ---- nodes ----
  const nodes = [];
  const byCell = new Map(); // "x,z" -> [node index]
  for (let x = Math.ceil(bounds.minX) + 1; x <= bounds.maxX - 1; x++) {
    for (let z = Math.ceil(bounds.minZ) + 1; z <= bounds.maxZ - 1; z++) {
      const local = near(x - 1, x + 1, z - 1, z + 1);
      const tops = [...new Set(local
        .filter((b) => b.minX < x + 0.35 && x - 0.35 < b.maxX && b.minZ < z + 0.35 && z - 0.35 < b.maxZ)
        .map((b) => b.maxY))];
      for (const y of tops) {
        if (y > (bounds.maxY ?? Infinity)) continue;          // a roof nobody can get onto
        if (hitWorld(local, x, y, z)) continue;               // no room to stand
        if (!hitWorld(local, x, y - 0.05, z, 0.05)) continue;  // nothing underfoot
        const id = nodes.length;
        nodes.push({ id, x, y, z, edges: [] });
        const k = key(x, z);
        if (!byCell.has(k)) byCell.set(k, []);
        byCell.get(k).push(id);
      }
    }
  }

  // ---- edges (validated by simulation) ----
  const dt = 1 / 30;
  function walk(a, b) {
    const local = near(Math.min(a.x, b.x) - 1, Math.max(a.x, b.x) + 1, Math.min(a.z, b.z) - 1, Math.max(a.z, b.z) + 1);
    const s = { pos: { x: a.x, y: a.y, z: a.z }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false };
    for (let i = 0; i < 24; i++) {
      const dx = b.x - s.pos.x, dz = b.z - s.pos.z, d = Math.hypot(dx, dz);
      stepPlayer(s, { wx: d > 1e-6 ? dx / d : 0, wz: d > 1e-6 ? dz / d : 0, speed: Math.min(6, d * 8), jump: false, crouch: false }, dt, local);
    }
    for (let i = 0; i < 40 && !s.onGround; i++) stepPlayer(s, { wx: 0, wz: 0, speed: 0 }, dt, local);
    return Math.hypot(b.x - s.pos.x, b.z - s.pos.z) < 0.3 && Math.abs(s.pos.y - b.y) < 0.3;
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const n of nodes) {
    for (const [dx, dz] of DIRS) {
      for (const mi of byCell.get(key(n.x + dx, n.z + dz)) || []) {
        const m = nodes[mi];
        if (m.y - n.y > 0.8 || n.y - m.y > 4.5) continue;
        if (walk(n, m)) n.edges.push({ to: mi, cost: Math.hypot(dx, m.y - n.y, dz) });
      }
    }
  }

  // ---- jump pads and lifts ----
  const landings = pads.map((d) => {
    const s = { pos: { x: d.x, y: d.y, z: d.z }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false };
    touchPad(s, [d]);
    for (let i = 0; i < 300 && !s.onGround; i++) stepPlayer(s, { wx: 0, wz: 0, speed: 0 }, dt, solids);
    return [s.pos.x, s.pos.y, s.pos.z];
  });
  const { nearest } = queriesFor(nodes);
  {
    pads.forEach((d, i) => {
      const to = nearest(landings[i]);
      if (to < 0) return;
      // every way off a pad is the flight: nobody walks across one
      for (const n of nodes) if (Math.abs(n.x - d.x) <= PAD_R && Math.abs(n.z - d.z) <= PAD_R && Math.abs(n.y - d.y) < 0.3) n.edges = [{ to, cost: Math.hypot(nodes[to].x - n.x, nodes[to].z - n.z) * 0.5 + 1 }];
    });
    lifts.forEach((l, i) => {
      const to = nearest(l.exit);
      if (to < 0) return;
      for (const n of nodes) if (Math.abs(n.x - l.x) < l.half && Math.abs(n.z - l.z) < l.half && Math.abs(n.y - l.y0) < 0.1) { n.lift = i; n.edges.push({ to, cost: 7 + (l.y1 - l.y0) }); }
    });
  }
  return navFrom(nodes, landings);
}

// ---- queries ----
function queriesFor(nodes) {
  const key = (i, j) => `${i},${j}`;
  const byCell = new Map(); // "x,z" -> [node index]
  for (const n of nodes) {
    const k = key(n.x, n.z);
    if (!byCell.has(k)) byCell.set(k, []);
    byCell.get(k).push(n.id);
  }
  function nearest(p, maxDy = 1.5) {
    let best = -1, bestD = Infinity;
    const cx = Math.round(p[0]), cz = Math.round(p[2]);
    for (let r = 0; r <= 3 && best < 0; r++) {
      for (let x = cx - r; x <= cx + r; x++) {
        for (let z = cz - r; z <= cz + r; z++) {
          for (const id of byCell.get(key(x, z)) || []) {
            const n = nodes[id];
            const dy = p[1] - n.y;
            if (dy < -0.7 || dy > maxDy) continue;
            const d = Math.hypot(n.x - p[0], (n.y - p[1]) * 2, n.z - p[2]);
            if (d < bestD) { bestD = d; best = id; }
          }
        }
      }
    }
    return best;
  }

  function path(from, to) {
    if (from < 0 || to < 0) return null;
    if (from === to) return [to];
    const g = new Map([[from, 0]]), prev = new Map();
    const goal = nodes[to];
    const h = (i) => Math.hypot(nodes[i].x - goal.x, nodes[i].y - goal.y, nodes[i].z - goal.z);
    const heap = [[h(from), from]];
    const push = (item) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    const closed = new Set();
    let expanded = 0;
    while (heap.length && expanded < 20000) {
      const [, cur] = pop();
      if (closed.has(cur)) continue;
      closed.add(cur); expanded++;
      if (cur === to) {
        const out = [to];
        let c = to;
        while (prev.has(c)) { c = prev.get(c); out.push(c); }
        return out.reverse();
      }
      for (const e of nodes[cur].edges) {
        const ng = g.get(cur) + e.cost;
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng); prev.set(e.to, cur);
          push([ng + h(e.to), e.to]);
        }
      }
    }
    return null;
  }

  // Nodes reachable from a start point (used to pick roaming goals that make sense)
  function reachableFrom(start) {
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const c = queue.pop();
      for (const e of nodes[c].edges) if (!seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
    }
    return [...seen];
  }

  return { nearest, path, reachableFrom };
}
const navFrom = (nodes, landings) => ({ nodes, landings, ...queriesFor(nodes) });

// A built graph as plain numbers for a file, and back. Building takes seconds, reading takes
// milliseconds, so the server keeps the graphs in files (see nav-cache.js).
export function packNav(nav) {
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return {
    xyz: nav.nodes.flatMap((n) => [n.x, n.y, n.z]),
    edges: nav.nodes.map((n) => n.edges.flatMap((e) => [e.to, r3(e.cost)])),
    lifts: nav.nodes.filter((n) => n.lift !== undefined).flatMap((n) => [n.id, n.lift]),
    landings: nav.landings,
  };
}
export function unpackNav(d) {
  const nodes = d.edges.map((e, id) => {
    const edges = [];
    for (let i = 0; i < e.length; i += 2) edges.push({ to: e[i], cost: e[i + 1] });
    return { id, x: d.xyz[id * 3], y: d.xyz[id * 3 + 1], z: d.xyz[id * 3 + 2], edges };
  });
  for (let i = 0; i < d.lifts.length; i += 2) nodes[d.lifts[i]].lift = d.lifts[i + 1];
  return navFrom(nodes, d.landings);
}
