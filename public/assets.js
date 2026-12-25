// Models and music are big and change rarely, so the browser should keep them for good. Each
// one is asked for with a stamp of its content (?v=...): a changed file gets a new address and
// is fetched again, an unchanged one never touches the network.
// The stamps are written into V when the site is built (scripts/asset-versions.js). Without
// them (a local server) the plain address is used and the browser checks the file on each visit.
const V = {};
export const asset = (url) => (V[url] ? `${url}?v=${V[url]}` : url);

// One loader for every model file. Models are packed by scripts/pack-assets.js (Draco shape,
// WebP pictures); a file that is not packed loads through it just the same.
let loader = null;
export function glbLoader() {
  loader ||= Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js')]).then(([{ GLTFLoader }, { DRACOLoader }]) => {
    const draco = new DRACOLoader().setDecoderPath('/vendor/jsm/libs/draco/gltf/');
    const gltf = new GLTFLoader().setDRACOLoader(draco);
    return { loadAsync: (url) => gltf.loadAsync(asset(url)) };
  });
  return loader;
}
