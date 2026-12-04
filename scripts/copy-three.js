// Copies Three.js into public/vendor for static hosting (Vercel).
// The Node server serves it from node_modules directly, so this is only needed for static deploys.
import fs from 'node:fs';
import path from 'node:path';
const src = path.join('node_modules', 'three', 'build');
const dst = path.join('public', 'vendor');
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (f.endsWith('.module.js') || f.endsWith('.core.js')) fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
console.log('three.js copied to public/vendor');
