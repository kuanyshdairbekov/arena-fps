// Mistakes that break the whole page at once and that nobody sees until they open the game:
// a file that does not parse, an import of a file or a name that is not there (typical after
// two changes are merged), a three.js addon that static hosting does not ship.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const rel = (f) => path.relative(ROOT, f);
const listJs = (dir, deep = true) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return deep && e.name !== 'vendor' && e.name !== 'node_modules' ? listJs(p) : [];
  return e.name.endsWith('.js') ? [path.join(ROOT, p)] : [];
});
const FILES = [...listJs('.', false), ...listJs('public'), ...listJs('scripts'), ...listJs('test')];
// three/addons folders that scripts/copy-three.js puts into public/vendor for static hosting
const ADDON_DIRS = /for \(const dir of \[([^\]]+)\]/.exec(fs.readFileSync(path.join(ROOT, 'scripts/copy-three.js'), 'utf8'))?.[1]?.match(/\w+/g) || [];

const strip = (src) => src.replace(/^\s*\/\/.*$/gm, ''); // whole-line comments only: "/*" also appears inside strings
function exportsOf(file, seen = new Set()) {
  if (seen.has(file)) return new Set();
  seen.add(file);
  const src = strip(fs.readFileSync(file, 'utf8')), out = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([\w$]+)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+\{([^}]+)\}/gm)) for (const n of m[1].split(',')) out.add(n.split(':').pop().trim());
  for (const m of src.matchAll(/^export\s*\{([^}]+)\}/gm)) for (const n of m[1].split(',')) if (n.trim()) out.add(n.trim().split(/\s+as\s+/).pop());
  for (const m of src.matchAll(/^export\s+\*\s+from\s+['"](\.[^'"]+)['"]/gm)) for (const n of exportsOf(path.resolve(path.dirname(file), m[1]), seen)) out.add(n);
  if (/^export\s+default\b/m.test(src)) out.add('default');
  return out;
}
function importsOf(file) {
  const src = strip(fs.readFileSync(file, 'utf8')), out = [];
  for (const m of src.matchAll(/^import\s+(?:([\w$]+)\s*,?\s*)?(?:\*\s+as\s+[\w$]+|\{([^}]*)\})?\s*(?:from\s+)?['"]([^'"]+)['"]/gm)) {
    const names = (m[2] || '').split(',').map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    if (m[1]) names.push('default');
    out.push({ from: m[3], names });
  }
  for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ from: m[1], names: [] });
  return out;
}

test('every script parses', async () => {
  assert.ok(FILES.length > 40, 'the game files were found');
  const check = (f) => new Promise((done) => execFile(process.execPath, ['--check', f], (err, _out, stderr) => done(err ? `${rel(f)}\n${stderr.split('\n').slice(0, 6).join('\n')}` : null)));
  const bad = [];
  for (let i = 0; i < FILES.length; i += 8) bad.push(...(await Promise.all(FILES.slice(i, i + 8).map(check))).filter(Boolean));
  assert.deepEqual(bad, []);
});

test('every import points at a file and a name that exist', () => {
  const bad = [];
  for (const file of FILES) {
    const inPublic = rel(file).startsWith('public' + path.sep);
    for (const { from, names } of importsOf(file)) {
      const spec = from.split('?')[0];
      let target = null;
      if (spec.startsWith('.')) target = path.resolve(path.dirname(file), spec);
      else if (spec.startsWith('/') && inPublic) {
        if (spec === '/vendor/rapier.mjs' || spec === '/config.js') continue; // served by the server itself
        target = path.join(ROOT, 'public', spec);
      } else if (spec.startsWith('three/addons/')) {
        const sub = spec.slice('three/addons/'.length);
        if (inPublic && !ADDON_DIRS.includes(sub.split('/')[0])) bad.push(`${rel(file)}: ${from} is in a three.js folder that scripts/copy-three.js does not copy`);
        target = path.join(ROOT, 'node_modules/three/examples/jsm', sub);
      } else if (inPublic && spec !== 'three') {
        bad.push(`${rel(file)}: the browser cannot load "${from}" (not in the import map of index.html)`);
        continue;
      } else continue; // node built-ins and packages
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) { bad.push(`${rel(file)}: ${from} does not exist`); continue; }
      if (!names.length || target.includes('node_modules')) continue;
      const have = exportsOf(target);
      for (const n of names) if (!have.has(n)) bad.push(`${rel(file)}: ${rel(target)} has no export "${n}"`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the page: its scripts, styles and icons exist, and so does every element the scripts ask for by id', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const bad = [];
  for (const m of html.matchAll(/(?:src|href)="(\/[^"#?]+)/g)) if (!fs.existsSync(path.join(ROOT, 'public', m[1]))) bad.push(`index.html: ${m[1]} does not exist`);
  assert.ok(/"three":\s*"\/vendor\/three\.module\.js"/.test(html), 'the import map still names three.js');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const file of listJs('public')) {
    const src = strip(fs.readFileSync(file, 'utf8'));
    // elements the scripts build themselves
    for (const m of src.matchAll(/\bid\s*=\s*['"`]([\w-]+)['"`]|\bid="([\w-]+)"/g)) ids.add(m[1] || m[2]);
  }
  for (const file of listJs('public')) {
    const src = strip(fs.readFileSync(file, 'utf8'));
    for (const m of src.matchAll(/getElementById\(\s*['"]([\w-]+)['"]\s*\)(\?)?/g)) if (!m[2] && !ids.has(m[1])) bad.push(`${rel(file)}: there is no element with id "${m[1]}"`);
  }
  assert.deepEqual(bad, []);
});

test('the web manifest is valid and its icons exist', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
  assert.ok(m.name && m.start_url);
  for (const i of m.icons || []) assert.ok(fs.existsSync(path.join(ROOT, 'public', i.src)), `${i.src} is missing`);
  JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
});

// The game client (public/client) and a match on the server (server/) are each cut into parts.
// Parts reach each other's later-loaded things through a shared object, which no tool checks:
// a misspelt name there is `undefined` only when that line runs. So: every name read from such an
// object must be put on it somewhere.
test('shared objects of the client and the server: every name that is read is also set', () => {
  const bad = [];
  const check = (dir, obj, setters) => {
    const files = listJs(dir).map((f) => [f, strip(fs.readFileSync(f, 'utf8'))]);
    const all = files.map(([, s]) => s).join('\n');
    const set = new Set();
    for (const re of setters) for (const m of all.matchAll(re)) for (const n of (m[1] || '').split(',')) { const k = n.trim().split(/[:\s=]/)[0]; if (k) set.add(k); }
    for (const m of all.matchAll(new RegExp(`\\b${obj}\\.([A-Za-z_$][\\w$]*)\\s*(?:=(?!=)|\\+\\+|--|[-+*/|&]=)`, 'g'))) set.add(m[1]);
    for (const [f, s] of files) for (const m of s.matchAll(new RegExp(`(?<![\\w$.])${obj}\\.([A-Za-z_$][\\w$]*)`, 'g'))) if (!set.has(m[1])) bad.push(`${rel(f)}: ${obj}.${m[1]} is never set`);
    return set.size;
  };
  const brace = (obj) => new RegExp(`Object\\.assign\\(${obj},\\s*\\{([^}]*)\\}`, 'g');
  assert.ok(check('public/client', 'late', [brace('late')]) > 3);
  assert.ok(check('public/client', 'shared', []) > 10);
  // a match: G starts with its parameters, parts add to it, and take from it by name
  const n = check('server', 'G', [brace('G'), /const G = \{([^}]*)\}/g]);
  assert.ok(n > 40);
  const all = listJs('server').map((f) => strip(fs.readFileSync(f, 'utf8'))).join('\n');
  const have = new Set();
  for (const re of [brace('G'), /const G = \{([^}]*)\}/g]) for (const m of all.matchAll(re)) for (const k of m[1].split(',')) if (k.trim()) have.add(k.trim());
  for (const m of all.matchAll(/\bG\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) have.add(m[1]);
  for (const f of listJs('server')) for (const m of strip(fs.readFileSync(f, 'utf8')).matchAll(/const \{([^}]*)\} = G;/g)) for (const k of m[1].split(',')) if (k.trim() && !have.has(k.trim())) bad.push(`${rel(f)}: takes ${k.trim()} from G, which nothing puts there`);
  assert.deepEqual([...new Set(bad)], []);
});
