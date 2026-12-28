// Mini-map in the corner: turns with the player, shows walls of the floor you are on, teammates,
// supplies and the way to the other side's base. Enemies appear only when you or a teammate can
// see them, or when they fire; afterwards the last known place fades out.
import * as THREE from 'three';

const RANGE = 27;          // metres from the centre to the rim
const PX = 6;              // map pixels per metre
const FADE = 2600;         // ms a lost enemy stays marked
const DEAD = 9000;         // ms the place of a death stays marked
const SIGHT = 70;
const ITEM_COLOR = { gun: '#e5e7eb', quad: '#c084fc', haste: '#fde047', jump: '#4ade80', invis: '#bae6fd', mega: '#38bdf8', shield: '#5b8cff', armor: '#9ccc65' };

export function createRadar(canvas, { map, me, remotes, solids, pickupOn, sideColor, isTouch }) {
  const g = canvas.getContext('2d'), B = map.bounds, pad = 12;
  const W = Math.ceil((B.maxX - B.minX + pad * 2) * PX), H = Math.ceil((B.maxZ - B.minZ + pad * 2) * PX);
  const layers = new Map(), known = new Map(); // floor height -> canvas; enemy id -> last sighting
  let deaths = [];                             // crosses where somebody has just died
  let nextLook = 0;

  // Plan of the map for someone standing at height y: what they can stand on, and what is in the way
  function layer(y) {
    if (layers.has(y)) return layers.get(y);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const p = c.getContext('2d');
    const rect = (b, grow = 0) => p.fillRect((b.minX - B.minX + pad) * PX - grow, (b.minZ - B.minZ + pad) * PX - grow, (b.maxX - b.minX) * PX + grow * 2, (b.maxZ - b.minZ) * PX + grow * 2);
    for (const d of map.deco || []) {
      if ((d.y ?? 0) > y + 1) continue;
      p.fillStyle = d.water ? '#2f7f9c' : '#' + new THREE.Color(d.color).lerp(new THREE.Color(0x26323a), 0.62).getHexString();
      rect(d);
    }
    const list = map.boxes.filter((b) => !b.ground && b.tree !== 'apple' && b.tree !== 'sakura').sort((a, b) => a.maxY - b.maxY);
    for (const b of list) if (b.maxY <= y + 0.6 && b.maxY > y - 3.2) { const k = Math.max(0, Math.min(1, (b.maxY - y + 3.2) / 3.8)); p.fillStyle = `rgba(${70 + k * 50},${88 + k * 52},${98 + k * 50},0.75)`; rect(b); }
    p.fillStyle = 'rgba(8,14,18,0.9)';
    const wall = list.filter((b) => b.maxY > y + 0.6 && b.minY < y + 1.7);
    for (const b of wall) rect(b, 1.4);                                            // dark outline
    for (const b of wall) { p.fillStyle = b.maxY > y + 1.7 ? '#d9c9a3' : '#8f9a8c'; rect(b); } // walls / low cover
    layers.set(y, c);
    if (layers.size > 8) layers.delete(layers.keys().next().value);
    return c;
  }

  function clear(a, b) { // nothing solid between two points
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    for (const s of solids) {
      let t0 = 0, t1 = 1;
      const lo = [s.minX, s.minY, s.minZ], hi = [s.maxX, s.maxY, s.maxZ];
      for (let i = 0; i < 3 && t0 <= t1; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (a[i] < lo[i] || a[i] > hi[i]) t0 = 2; continue; }
        const u = (lo[i] - a[i]) / d[i], v = (hi[i] - a[i]) / d[i];
        t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      }
      if (t0 <= t1) return false;
    }
    return true;
  }
  const mark = (id, r, now) => known.set(id, { x: r.group.position.x, y: r.group.position.y, z: r.group.position.z, yaw: r.group.rotation.y, at: now });
  function look(now, mate) {
    const eyes = [];
    if (me.alive) eyes.push([me.pos.x, me.pos.y + me.eyeH, me.pos.z, me.yaw]);
    for (const [, r] of remotes) if (r.alive && r.buf.length && mate(r)) { const q = r.group.position; eyes.push([q.x, q.y + (r.crouch ? 1 : 1.6), q.z, r.group.rotation.y]); }
    for (const [id, r] of remotes) {
      if (!r.alive || !r.buf.length || mate(r)) { known.delete(id); continue; }
      if (r.fx & 8) continue; // invisible: only their shots give them away
      const q = r.group.position, to = [q.x, q.y + (r.crouch ? 0.8 : 1.35), q.z];
      for (const e of eyes) {
        const dx = to[0] - e[0], dz = to[2] - e[2], d = Math.hypot(dx, dz);
        if (d > SIGHT || (d > 2 && (-Math.sin(e[3]) * dx - Math.cos(e[3]) * dz) / d < 0.55)) continue;
        if (clear(e, to)) { mark(id, r, now); break; }
      }
    }
    for (const id of known.keys()) if (!remotes.has(id)) known.delete(id);
  }

  function update(now, { teams, myTeam, foe, marks }) {
    const size = canvas.clientWidth;
    if (!size) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), px = Math.round(size * dpr);
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const mate = (r) => teams && r.team === myTeam;
    if (now >= nextLook) { nextLook = now + (isTouch ? 200 : 120); look(now, mate); }
    const R = px / 2, S = (R - 3 * dpr) / RANGE, cos = Math.cos(me.yaw), sin = Math.sin(me.yaw);
    // world offset -> screen: the way you look is up
    const at = (x, z) => { const dx = x - me.pos.x, dz = z - me.pos.z; return [(dx * cos - dz * sin) * S, (dx * sin + dz * cos) * S]; };
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px); g.translate(R, R);
    g.save();
    g.beginPath(); g.arc(0, 0, R - 2 * dpr, 0, 7); g.clip();
    g.fillStyle = 'rgba(17,27,33,0.8)'; g.fillRect(-R, -R, px, px);
    g.save(); g.rotate(me.yaw); g.scale(S / PX, S / PX); g.globalAlpha = 0.92;
    g.drawImage(layer(Math.round(me.pos.y / 1.2) * 1.2), -(me.pos.x - B.minX + pad) * PX, -(me.pos.z - B.minZ + pad) * PX);
    g.restore();
    // field of view
    g.fillStyle = 'rgba(150,235,220,0.13)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, -Math.PI / 2 - 0.75, -Math.PI / 2 + 0.75); g.fill();
    const u = dpr * (size < 130 ? 0.82 : 1);
    map.pickups.forEach((p, i) => {
      if (!pickupOn(i)) return;
      const [x, y] = at(p.p[0], p.p[2]); if (Math.hypot(x, y) > R) return;
      g.fillStyle = 'rgba(8,14,18,0.85)'; g.beginPath(); g.roundRect(x - 5 * u, y - 5 * u, 10 * u, 10 * u, 2.5 * u); g.fill();
      if (p.type !== 'med' && p.type !== 'ammo') { g.fillStyle = ITEM_COLOR[p.type] || '#fff'; g.beginPath(); g.moveTo(x, y - 3.6 * u); g.lineTo(x + 3.6 * u, y); g.lineTo(x, y + 3.6 * u); g.lineTo(x - 3.6 * u, y); g.fill(); } else if (p.type === 'med') { g.fillStyle = '#6ee7a0'; g.fillRect(x - 3.2 * u, y - 1 * u, 6.4 * u, 2 * u); g.fillRect(x - 1 * u, y - 3.2 * u, 2 * u, 6.4 * u); } else { g.fillStyle = '#f4c95d'; for (const k of [-2.4, 0, 2.4]) g.fillRect(x + (k - 0.75) * u, y - 2.8 * u, 1.5 * u, 5.6 * u); }
    });
    const arrow = (x, y, a, color, s, alpha = 1) => {
      g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(a);
      g.beginPath(); g.moveTo(0, -6.4 * s); g.lineTo(4.6 * s, 4.6 * s); g.lineTo(0, 2.2 * s); g.lineTo(-4.6 * s, 4.6 * s); g.closePath();
      g.lineWidth = 2.4 * u; g.strokeStyle = 'rgba(5,10,13,0.9)'; g.stroke(); g.fillStyle = color; g.fill(); g.restore();
    };
    // above or below you: a small chevron beside the marker
    const level = (x, y, dy, color, alpha) => { if (Math.abs(dy) < 1.8) return; const k = dy > 0 ? -1 : 1; g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = 1.8 * u; g.beginPath(); g.moveTo(x + 6 * u, y - k * 1.8 * u); g.lineTo(x + 9 * u, y + k * 1.8 * u); g.lineTo(x + 12 * u, y - k * 1.8 * u); g.stroke(); g.restore(); };
    const rim = (x, y, m) => { const d = Math.hypot(x, y), k = d > R - m ? (R - m) / d : 1; return [x * k, y * k, k < 1]; };
    for (const r of remotes.values()) if (r.alive && r.buf.length && mate(r)) {
      const q = r.group.position, [x, y, out] = rim(...at(q.x, q.z), 8 * u);
      if (out) { g.fillStyle = '#7fd8ff'; g.beginPath(); g.arc(x, y, 2.8 * u, 0, 7); g.fill(); } else { arrow(x, y, me.yaw - r.group.rotation.y, '#7fd8ff', 0.9 * u); level(x, y, q.y - me.pos.y, '#7fd8ff', 1); }
    }
    for (const [id, k] of known) {
      const age = now - k.at; if (age > FADE) { known.delete(id); continue; }
      const fresh = age < 350, a = fresh ? 1 : 1 - age / FADE * 0.85, [x, y, out] = rim(...at(k.x, k.z), 8 * u);
      if (fresh && !out) arrow(x, y, me.yaw - k.yaw, '#ff5a4d', 1.05 * u); else { g.globalAlpha = a; g.fillStyle = '#ff5a4d'; g.strokeStyle = 'rgba(5,10,13,0.9)'; g.lineWidth = 2 * u; g.beginPath(); g.arc(x, y, 3.8 * u, 0, 7); g.stroke(); g.fill(); g.globalAlpha = 1; }
      level(x, y, k.y - me.pos.y, '#ff5a4d', a);
    }
    // where somebody has just died: a cross that fades out (red: an enemy, blue: one of ours, white: me)
    deaths = deaths.filter((k) => now - k.at < DEAD);
    for (const k of deaths) {
      const age = now - k.at, [x, y] = rim(...at(k.x, k.z), 8 * u), s = (age < 300 ? 6.4 - age / 300 * 2.2 : 4.2) * u;
      g.save(); g.globalAlpha = age < DEAD * 0.6 ? 1 : 1 - (age - DEAD * 0.6) / (DEAD * 0.4) * 0.9; g.lineCap = 'round';
      for (const [w, c] of [[4.2 * u, 'rgba(5,10,13,0.9)'], [2.2 * u, k.color]]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke(); }
      g.restore();
      level(x, y, k.y - me.pos.y, k.color, 1);
    }
    arrow(0, 0, 0, '#ffffff', 1.15 * u);
    g.restore();
    // rim, the other side's base and north
    g.lineWidth = 2 * dpr; g.strokeStyle = 'rgba(150,235,220,0.55)'; g.beginPath(); g.arc(0, 0, R - 2 * dpr, 0, 7); g.stroke();
    const badge = (x, y, text, fill, ink) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, 7.2 * u, 0, 7); g.fill(); g.fillStyle = ink; g.font = `700 ${9.5 * u}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 0.6 * u); };
    { const n = [-sin * -1 * (R - 9 * u), -cos * (R - 9 * u)]; badge(n[0], n[1], 'С', 'rgba(8,14,18,0.9)', '#cfeee8'); }
    if (foe) { const [x, y] = rim(...at(foe.x, foe.z), 9 * u); badge(x, y, '⚑', foe.color, '#fff'); }
    // marks: places worth knowing (the points of a bomb match, the bomb); they stay on the rim when far away
    for (const m of marks || []) {
      const [x, y] = rim(...at(m.x, m.z), 9 * u);
      if (m.small) { g.fillStyle = m.color; g.strokeStyle = '#fff'; g.lineWidth = 1.5 * u; g.beginPath(); g.arc(x, y, 3.6 * u, 0, 7); g.fill(); g.stroke(); } else badge(x, y, m.text, m.color, '#111');
    }
  }
  // Somebody died at p. The mini-map never tells more than the player's side already knows: the cross is
  // drawn for my own death, a teammate's, an enemy killed by me or a teammate, and an enemy who was
  // marked on the mini-map at that moment. A fight between strangers out of sight leaves nothing.
  function death(id, p, now, { mine, mate, byUs }) {
    const seen = known.has(id) && now - known.get(id).at < FADE;
    known.delete(id);
    if (!mine && !mate && !byUs && !seen) return false;
    deaths.push({ x: p[0], y: p[1] - 1, z: p[2], at: now, color: mine ? '#ffffff' : mate ? '#7fd8ff' : '#ff5a4d' });
    if (deaths.length > 12) deaths.shift();
    return true;
  }
  return { update, death, shot: (id, now) => { const r = remotes.get(id); if (r && r.alive && r.buf.length) mark(id, r, now); }, reset: () => { known.clear(); deaths = []; }, known, get deaths() { return deaths; } };
}
