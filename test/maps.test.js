// Every map: the data makes sense and the bots can walk everywhere a player or a pickup is put.
// A crate dropped onto a spawn or a wall that cuts a room off shows up here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, WEAPONS, WEAPON_ORDER, POWERUPS, PLAYER, liftBox, liftTop, liftTrip, leafBox, fxBits } from '../public/map.js';
import { hitWorld, stepPlayer } from '../public/physics.js';
import { SKINS, SKIN, skinsOf, skinFor } from '../public/skins.js';
import { WEAPON_SKINS, SKINNED, weaponSkin, readWeaponSkins, packWeaponSkins, unpackWeaponSkins } from '../public/weapon-skins.js';
import { buildNav } from '../nav.js';

const solidsOf = (M) => M.boxes.concat((M.lifts || []).map(liftBox));
const spawnsOf = (M) => [...M.spawns, ...M.teamSpawns.flat()];
const PICKUPS = new Set(['ammo', 'med', 'gun', 'mega', 'armor', ...Object.keys(POWERUPS)]);

for (const [id, M] of Object.entries(MAPS)) {
  test(`map ${id}: data`, () => {
    assert.equal(M.id, id);
    assert.ok(M.name && M.bounds && M.boxes.length > 50);
    for (const b of M.boxes) {
      assert.ok([b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ].every(Number.isFinite), `a solid without numbers: ${JSON.stringify(b)}`);
      assert.ok(b.minX <= b.maxX && b.minY <= b.maxY && b.minZ <= b.maxZ, `a solid turned inside out: ${JSON.stringify(b)}`);
    }
    assert.ok(M.spawns.length >= 8, 'enough places to spawn');
    assert.equal(M.teamSpawns.length, 2);
    for (const side of M.teamSpawns) assert.ok(side.length >= 4);
    for (const p of M.pickups) {
      assert.ok(PICKUPS.has(p.type), `unknown pickup ${p.type}`);
      if (p.type === 'gun') assert.ok(WEAPONS[p.w], `unknown gun ${p.w}`);
    }
    for (const w of M.loadout || []) assert.ok(WEAPONS[w], `unknown weapon in the loadout: ${w}`);
    // on a map where you start without guns, each one must lie somewhere
    if (M.loadout) for (const w of ['rifle', 'shotgun', 'sniper']) assert.ok(M.pickups.some((p) => p.type === 'gun' && p.w === w), `${w} is nowhere on the map`);
  });

  test(`map ${id}: spawns and pickups are in the open, on the ground, inside the walls`, () => {
    const solids = solidsOf(M);
    for (const [x, y, z] of spawnsOf(M)) {
      const at = `spawn ${x}, ${y}, ${z}`;
      assert.ok(x > M.bounds.minX && x < M.bounds.maxX && z > M.bounds.minZ && z < M.bounds.maxZ, `${at} is outside the map`);
      const b = hitWorld(solids, x, y + 0.01, z);
      assert.equal(b, null, `${at} is inside a solid ${JSON.stringify(b)}`);
      assert.ok(hitWorld(solids, x, y - 0.3, z, 0.3), `${at} hangs in the air`);
      // and the player can stand there: a few frames later they are still at the same spot
      const s = { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false };
      for (let i = 0; i < 30; i++) stepPlayer(s, { wx: 0, wz: 0, speed: 0 }, 1 / 60, solids);
      assert.ok(Math.hypot(s.pos.x - x, s.pos.z - z) < 0.01 && Math.abs(s.pos.y - y) < 0.35, `${at}: the player slides away to ${s.pos.x}, ${s.pos.y}, ${s.pos.z}`);
    }
    for (const { type, p: [x, y, z] } of M.pickups) {
      // it may lie on a low stone, but its middle must be seen
      const b = solids.find((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && y + 0.45 > b.minY && y + 0.45 < b.maxY);
      assert.equal(b, undefined, `pickup ${type} at ${x}, ${y}, ${z} is buried in a solid ${JSON.stringify(b)}`);
    }
  });

  test(`map ${id}: bots can walk between every spawn and every pickup`, () => {
    const nav = buildNav(solidsOf(M), M.bounds, { pads: M.pads, lifts: M.lifts });
    assert.ok(nav.nodes.length > 1000);
    const home = nav.nearest(M.spawns[0]);
    assert.ok(home >= 0);
    const reach = new Set(nav.reachableFrom(home));
    assert.ok(reach.size > nav.nodes.length * 0.5, 'most of the map is one piece');
    const points = [...spawnsOf(M).map((p) => ['spawn', p]), ...M.pickups.map((p) => [`pickup ${p.type}${p.w ? ' ' + p.w : ''}`, p.p])];
    for (const [what, p] of points) {
      const n = nav.nearest(p), at = `${what} at ${p.join(', ')}`;
      assert.ok(n >= 0, `${at}: no walkable point near it`);
      assert.ok(Math.hypot(nav.nodes[n].x - p[0], nav.nodes[n].z - p[2]) <= 1.2, `${at}: the nearest walkable point is too far`);
      assert.ok(reach.has(n), `${at}: bots cannot get there`);
      assert.ok(nav.path(n, home), `${at}: bots cannot get back from there`);
    }
    // a path is a chain of real steps
    const far = nav.nearest(M.spawns[M.spawns.length - 1]), path = nav.path(home, far);
    assert.equal(path[0], home); assert.equal(path.at(-1), far);
    for (let i = 1; i < path.length; i++) assert.ok(nav.nodes[path[i - 1]].edges.some((e) => e.to === path[i]));
    // jump pads land on something bots can walk on, lifts lead somewhere
    (M.pads || []).forEach((d, i) => assert.ok(nav.nearest(nav.landings[i]) >= 0, `the pad at ${d.x}, ${d.y}, ${d.z} throws into nowhere`));
    (M.lifts || []).forEach((l) => {
      assert.ok(nav.nodes.some((n) => n.lift !== undefined && Math.abs(n.x - l.x) < l.half && Math.abs(n.z - l.z) < l.half), `bots cannot use the lift at ${l.x}, ${l.z}`);
      assert.ok(nav.nearest(l.exit) >= 0);
    });
  });

  test(`map ${id}: doors and lifts`, () => {
    for (const d of M.doors || []) for (const l of d.leaves) for (const open of [false, true]) {
      const b = leafBox(l, open);
      assert.ok(b.minX < b.maxX && b.minY < b.maxY && b.minZ < b.maxZ && [b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite));
    }
    for (const l of M.lifts || []) {
      const trip = liftTrip(l);
      assert.equal(liftTop(l, -1), l.y0); assert.equal(liftTop(l, 0), l.y0); assert.equal(liftTop(l, trip + 1), l.y0);
      let top = 0, last = l.y0;
      for (let ms = 0; ms <= trip; ms += 50) {
        const y = liftTop(l, ms);
        assert.ok(y >= l.y0 - 1e-9 && y <= l.y1 + 1e-9 && Math.abs(y - last) < 0.25, 'the platform moves smoothly between its two floors');
        top = Math.max(top, y); last = y;
      }
      assert.equal(top, l.y1);
    }
  });
}

// A copier once stood in the server room door of the Tower. Maps that list their doorways get them checked:
// nothing solid within a metre on either side of the opening, up to head height.
for (const [id, M] of Object.entries(MAPS)) {
  if (!M.doorways) continue;
  test(`map ${id}: doorways are clear`, () => {
    for (const d of M.doorways) {
      const near = [d.at - 1.1, d.at + 1.1], wide = [d.a + 0.15, d.b - 0.15];
      const [x0, x1] = d.axis === 'x' ? wide : near, [z0, z1] = d.axis === 'x' ? near : wide;
      const hit = solidsOf(M).find((b) => b.minX < x1 && b.maxX > x0 && b.minZ < z1 && b.maxZ > z0 && b.minY < d.y + 1.8 && b.maxY > d.y + 0.45);
      assert.ok(!hit, `doorway ${JSON.stringify(d)} is blocked by ${JSON.stringify(hit)}`);
    }
  });
}

test('weapons: every gun has the numbers the game reads', () => {
  const slots = new Set();
  for (const [id, d] of Object.entries(WEAPONS)) {
    assert.ok(d.name && d.short && ['gun', 'melee', 'nade'].includes(d.type), id);
    assert.ok(!slots.has(d.slot), `${id}: two weapons on key ${d.slot}`); slots.add(d.slot);
    for (const k of ['dmg', 'fireMs', 'speedMul']) assert.ok(d[k] > 0, `${id}.${k}`);
    if (d.type !== 'gun') continue;
    for (const k of ['headMul', 'mag', 'reserve', 'reloadMs', 'range', 'adsFov', 'rise', 'riseN', 'cool']) assert.ok(d[k] > 0, `${id}.${k}`);
    for (const k of ['spread', 'adsSpread', 'moveSpread', 'recoil']) assert.ok(d[k] >= 0, `${id}.${k}`);
    assert.ok(d.adsSpread <= d.spread, `${id}: aiming must not be less accurate`);
  }
  assert.deepEqual(WEAPON_ORDER.map((w) => WEAPONS[w].slot), [...slots].sort((a, b) => a - b));
  assert.deepEqual(WEAPON_ORDER.slice(0, 4), ['rifle', 'pistol', 'knife', 'grenade'], 'keys 1 to 4');
  const pace = (w) => WEAPONS[w].speedMul;
  assert.ok(pace('knife') > pace('pistol') && pace('pistol') > pace('rifle') && pace('rifle') > pace('sniper'), 'the lighter the weapon, the faster the run');
  assert.equal(Math.min(...Object.values(WEAPONS).map((d) => d.speedMul)), pace('sniper'));
  assert.ok(PLAYER.eye < PLAYER.height && PLAYER.radius > 0);
});

test('boosts: each has its own bit', () => {
  const bits = Object.values(POWERUPS).map((p) => p.bit);
  assert.equal(new Set(bits).size, bits.length);
  for (const b of bits) assert.equal(b & (b - 1), 0);
  assert.equal(fxBits({}, 1000), 0);
  assert.equal(fxBits({ quad: 2000, haste: 500, shield: 1001 }, 1000), POWERUPS.quad.bit | POWERUPS.shield.bit);
});

test('skins: both sides have characters, with their model and portrait files', async () => {
  const fs = await import('node:fs');
  const pub = new URL('../public/', import.meta.url);
  assert.equal(new Set(SKINS.map((s) => s.id)).size, SKINS.length);
  for (const side of [0, 1]) assert.ok(skinsOf(side).length >= 1);
  for (const s of SKINS) {
    assert.ok(s.name && (s.side === 0 || s.side === 1), s.id);
    for (const f of [`models/soldiers/${s.id}.glb`, `models/soldiers/${s.id}-low.glb`, `ui/char-${s.id}.jpg`]) assert.ok(fs.existsSync(new URL(f, pub)), `${f} is missing`);
  }
  assert.equal(skinFor('kz', 1), SKIN.kz);
  assert.equal(skinFor('kz', 0).side, 0, 'a character of the other side is replaced');
  assert.equal(skinFor('no-such', 1).side, 1);
  assert.equal(skinFor(undefined).side, 0);
});

test('weapon finishes: every one has its files, and a choice survives the trip through the server', async () => {
  const fs = await import('node:fs');
  const pub = new URL('../public/', import.meta.url);
  for (const w of SKINNED) {
    assert.ok(WEAPONS[w], `${w} is a weapon`);
    assert.equal(new Set(WEAPON_SKINS[w].map((s) => s.id)).size, WEAPON_SKINS[w].length);
    assert.ok(fs.existsSync(new URL(`ui/wskin-${w}.jpg`, pub)), `the menu picture of the standard ${w} is missing`);
    for (const s of WEAPON_SKINS[w]) {
      assert.ok(s.name && /^[a-z]+$/.test(s.id), `${w} ${s.id}`); // ids travel joined by commas
      const base = `models/skins/${w}-${s.id}`;
      const files = w === 'knife' ? [`${base}.glb`, `${base}-low.glb`] : [`${base}.webp`, `${base}-orm.webp`, `${base}-low.webp`, `${base}-orm-low.webp`];
      for (const f of [...files, `ui/wskin-${w}-${s.id}.jpg`]) assert.ok(fs.existsSync(new URL(f, pub)), `${f} is missing`);
    }
  }
  const mine = { rifle: 'orda', sniper: '', knife: 'qanjar' };
  assert.deepEqual(unpackWeaponSkins(packWeaponSkins(readWeaponSkins(mine))), mine);
  // anything else a browser may send becomes the standard look
  for (const bad of [undefined, null, 7, 'orda', [], { rifle: 'no-such', sniper: 'orda', knife: { length: 1e9 } }]) {
    assert.deepEqual(readWeaponSkins(bad), { rifle: '', sniper: '', knife: '' });
  }
  assert.deepEqual(unpackWeaponSkins(undefined), { rifle: '', sniper: '', knife: '' });
  assert.equal(weaponSkin('rifle', 'qanjar'), undefined, 'a finish of another weapon');
});

test('weapon inspection: every weapon that can be shown starts and ends in the hands, the key is listed', async () => {
  const { inspectPose, inspectMs, canInspect } = await import('../public/inspect.js');
  // keybinds.js needs a browser, so its table is read as text
  const binds = (await import('node:fs')).readFileSync(new URL('../public/keybinds.js', import.meta.url), 'utf8');
  assert.match(binds, /id: 'inspect', label: '[^']+', code: 'KeyF'/);
  assert.equal(binds.match(/code: 'KeyF'/g).length, 1, 'the key is not taken by another action');
  for (const w of WEAPON_ORDER) {
    const def = WEAPONS[w];
    if (!canInspect(def)) { assert.equal(def.type, 'nade'); continue; }
    const ms = inspectMs(w), out = [];
    assert.ok(ms >= 2500 && ms <= 4500, `${w}: ${ms} ms`);
    for (const t of [0, ms]) {
      inspectPose(w, t, out);
      out.forEach((v, i) => assert.ok(Math.abs(i > 2 ? Math.sin(v / 2) : v) < 1e-9, `${w} at ${t}: ${out}`));
    }
    // it really turns: far from the resting pose in the middle, and never out of reach of the arm
    let turn = 0;
    for (let t = 0; t <= ms; t += 20) { inspectPose(w, t, out); turn = Math.max(turn, Math.abs(out[4]) + Math.abs(out[5])); assert.ok(Math.hypot(out[0], out[1], out[2]) < 0.45, `${w} at ${t}`); }
    assert.ok(turn > 0.9, `${w} turns ${turn}`);
  }
});
