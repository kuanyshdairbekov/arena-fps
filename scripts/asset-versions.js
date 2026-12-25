// Stamps every model and music file with a short hash of its content, so browsers can keep them
// for good and still get a changed file at once (see public/assets.js). Run when the site is
// built; the stamps are not committed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const V = {};
for (const dir of ['models', 'music']) {
  for (const file of walk(path.join('public', dir)).sort()) {
    V['/' + path.relative('public', file).split(path.sep).join('/')] = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
  }
}
const target = path.join('public', 'assets.js');
const src = fs.readFileSync(target, 'utf8');
const out = src.replace(/^const V = .*;$/m, `const V = ${JSON.stringify(V)};`);
if (out === src && !/^const V = \{"/m.test(src)) throw new Error('public/assets.js: the line "const V = ...;" was not found');
fs.writeFileSync(target, out);
console.log(`${Object.keys(V).length} models and music files stamped`);
