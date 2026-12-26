// A photographed sky for a map: one wide picture wrapped all the way round the horizon, from the
// far hills at its bottom edge up to the zenith. The pictures were generated for this game
// (Higgsfield) and made to wrap by scripts outside the game; here is only where the sun and the
// horizon are in each, and the colours the haze and the top of the dome take from it.
import * as THREE from 'three';

// sunU: where the sun is across the picture (0..1). line: how far up the picture the horizon is.
// haze: the colour distant things fade into (linear). top: the sky straight overhead (linear).
// gain: brightness of the picture. far: what the ground beyond the walls is made of.
export const SKY_PHOTO = {
  villa: { file: 'villa', sunU: 0.3555, line: 0.1, haze: [0.5, 0.4, 0.36], top: [0.043, 0.082, 0.163], gain: 1.15 },
  desert: { file: 'desert', sunU: 0.3123, line: 0.107, haze: [0.6, 0.38, 0.26], top: [0.038, 0.097, 0.187], gain: 1.1 },
  fort: { file: 'fort', sunU: 0.3298, line: 0.09, haze: [0.3, 0.33, 0.38], top: [0.238, 0.288, 0.386], gain: 1.15 },
};

export const skyHaze = (cfg) => new THREE.Color().setRGB(...cfg.haze);

// The dome's material. sunDir: unit vector towards the game's sun; the picture is turned so its
// own sun stands in that direction. hazeGlsl: lookHaze() from look.js, so sky and haze share a horizon.
export async function photoSkyMaterial(cfg, sunDir, hazeGlsl) {
  const tex = await new THREE.TextureLoader().loadAsync(`/textures/sky/${cfg.file}.webp`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false; tex.minFilter = tex.magFilter = THREE.LinearFilter; // no seam where the picture wraps
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      pano: { value: tex }, top: { value: new THREE.Color().setRGB(...cfg.top) }, gain: { value: cfg.gain ?? 1 },
      // x: azimuth of the game's sun, y: the sun in the picture, z: the horizon in the picture, w: picture heights per radian upwards
      fit: { value: new THREE.Vector4(Math.atan2(sunDir.z, sunDir.x), cfg.sunU, cfg.line, (1 - cfg.line) / (Math.PI / 2)) },
      time: { value: 0 },
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D pano; uniform vec3 top; uniform float gain; uniform vec4 fit; varying vec3 vDir;
      ${hazeGlsl}
      void main() {
        vec3 dir = normalize(vDir);
        float el = asin(clamp(dir.y, -1.0, 1.0));
        float u = fit.y + (atan(dir.z, dir.x) - fit.x) / 6.2831853;
        float v = fit.z + el * fit.w;
        vec3 c = texture2D(pano, vec2(u, clamp(v, 0.004, 0.996))).rgb * gain;
        c = mix(c, top * gain, smoothstep(0.84, 1.0, v));              // the picture's top row would pinch at the zenith
        vec3 hz = lookHaze(dir);
        c = mix(c, hz, 0.55 * (1.0 - smoothstep(0.0, 0.05, abs(v - fit.z)))); // the far land sits in the same haze as the map
        c = mix(hz, c, smoothstep(-0.02, fit.z * 0.6, v));             // under the picture: haze
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
