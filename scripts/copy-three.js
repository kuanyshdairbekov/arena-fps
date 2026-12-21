// Copies Three.js (and the addons the game uses) into public/vendor for static hosting (Vercel).
// The Node server serves them from node_modules directly, so this is only needed for static deploys.
import fs from 'node:fs';
import path from 'node:path';
const src = path.join('node_modules', 'three', 'build');
const dst = path.join('public', 'vendor');
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (f.endsWith('.module.js') || f.endsWith('.core.js')) fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
// three/addons/* -> /vendor/jsm/*
const jsm = path.join('node_modules', 'three', 'examples', 'jsm');
for (const dir of ['postprocessing', 'shaders', 'geometries', 'utils', 'math', 'objects', 'environments', 'loaders']) {
  fs.cpSync(path.join(jsm, dir), path.join(dst, 'jsm', dir), { recursive: true });
}
console.log('three.js copied to public/vendor');
