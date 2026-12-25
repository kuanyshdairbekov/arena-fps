// Makes the game's downloads smaller without changing how it looks. Run it after adding or
// rebuilding a model or a texture; files that are already packed are left alone.
//
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions draco3dgltf sharp
//   node scripts/pack-assets.js            (add --dry to only print what would change)
//
// - public/models/**/*.glb: the shape is packed with Draco and the pictures inside are stored as
//   WebP. The loaders unpack both (public/glb.js); names, parts and bones stay as they were.
// - public/textures/*.jpg: stored as WebP under the same name, the .jpg is removed. Relief
//   (normal) maps get a higher quality than colour, because their errors show as false bumps.
// The packers are not in package.json on purpose: the servers never need them.
import fs from 'node:fs';
import path from 'node:path';

const DRY = process.argv.includes('--dry');
const QUALITY = { color: 86, data: 90 }; // WebP quality: colour pictures, and relief/roughness maps
const kb = (n) => `${Math.round(n / 1024)}K`;
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

const { NodeIO } = await import('@gltf-transform/core');
const { KHRDracoMeshCompression, EXTTextureWebP } = await import('@gltf-transform/extensions');
const { draco, listTextureSlots } = await import('@gltf-transform/functions');
const draco3d = (await import('draco3dgltf')).default;
const sharp = (await import('sharp')).default;

const webp = (input, isColor) => sharp(input).webp({ quality: isColor ? QUALITY.color : QUALITY.data, effort: 6, smartSubsample: true }).toBuffer();

const io = new NodeIO().registerExtensions([KHRDracoMeshCompression, EXTTextureWebP]).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

let before = 0, after = 0;
for (const file of walk('public/models').filter((f) => f.endsWith('.glb'))) {
  const size = fs.statSync(file).size;
  const doc = await io.read(file);
  const root = doc.getRoot();
  const packed = root.listExtensionsUsed().some((e) => e.extensionName === 'KHR_draco_mesh_compression');
  const pictures = root.listTextures().filter((t) => t.getMimeType() !== 'image/webp' && t.getImage());
  if (packed && !pictures.length) continue;
  for (const t of pictures) {
    const isColor = listTextureSlots(t).some((s) => /baseColor|emissive/i.test(s));
    const out = await webp(Buffer.from(t.getImage()), isColor);
    if (out.length < t.getImage().length) { t.setImage(new Uint8Array(out)); t.setMimeType('image/webp'); }
  }
  if (pictures.some((t) => t.getMimeType() === 'image/webp')) doc.createExtension(EXTTextureWebP).setRequired(true);
  // 14 bits of position is finer than 0.1 mm on a rifle; the vertex order is free to change
  if (!packed) await doc.transform(draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeGeneric: 12 }));
  const out = await io.writeBinary(doc);
  before += size; after += out.length;
  console.log(`${file}: ${kb(size)} -> ${kb(out.length)}`);
  if (!DRY) fs.writeFileSync(file, out);
}

for (const file of walk('public/textures').filter((f) => f.endsWith('.jpg'))) {
  const size = fs.statSync(file).size;
  const out = await webp(file, /_diff_/.test(file));
  before += size; after += out.length;
  console.log(`${file}: ${kb(size)} -> ${kb(out.length)}`);
  if (!DRY) { fs.writeFileSync(file.replace(/\.jpg$/, '.webp'), out); fs.rmSync(file); }
}
console.log(`total: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);
