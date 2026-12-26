// Makes a rifle or sniper finish (public/weapon-skins.js) from a repainted copy of the game's model.
//
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions sharp
//   node scripts/weapon-finish.js repainted.glb rifle barys
//
// The repaint must keep the model's texture layout (Higgsfield 3D "retexture" with
// enable_original_uv; the source is public/models/<weapon>.glb unpacked, without its `far` mesh).
// Only its pictures are used: public/models/skins/<weapon>-<id>.webp (colour) and -orm.webp
// (roughness and metal), plus half-size -low copies for phones. The relief stays the model's own.
import fs from 'node:fs';

const [src, weapon, id] = process.argv.slice(2);
if (!src || !weapon || !id) { console.error('usage: node scripts/weapon-finish.js repainted.glb <weapon> <id>'); process.exit(1); }
const ROUGH = 0.35; // generated finishes are too glossy: in the sun the gun turns white (as in tools/blender/build_gun.py)
const SIZE = 2048;

const { NodeIO } = await import('@gltf-transform/core');
const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
const sharp = (await import('sharp')).default;
const mat = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(src)).getRoot().listMaterials()[0];
const colour = mat?.getBaseColorTexture()?.getImage(), orm = mat?.getMetallicRoughnessTexture()?.getImage();
if (!colour || !orm) { console.error('no colour or roughness picture in', src); process.exit(1); }

fs.mkdirSync('public/models/skins', { recursive: true });
const out = `public/models/skins/${weapon}-${id}`;
for (const [low, size] of [['', SIZE], ['-low', SIZE / 2]]) {
  await sharp(colour).resize(size, size).webp({ quality: 86, effort: 6, smartSubsample: true }).toFile(`${out}${low}.webp`);
  // green is roughness, blue is metal; red (occlusion) is not used
  const { data, info } = await sharp(orm).resize(size, size).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) { data[i] = 255; data[i + 1] = Math.round(255 * ROUGH + data[i + 1] * (1 - ROUGH)); }
  await sharp(data, { raw: info }).webp({ quality: 88, effort: 6 }).toFile(`${out}-orm${low}.webp`);
  console.log(`${out}${low}.webp`, fs.statSync(`${out}${low}.webp`).size, `${out}-orm${low}.webp`, fs.statSync(`${out}-orm${low}.webp`).size);
}
