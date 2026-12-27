// Modelled props (furniture, street clutter) shared by the maps. A map says where each one stands;
// here is how big it is. The server only sees the collision box, the page draws the model from
// /models/props/<name>.glb (props-models.js), stretched to exactly this box.
// [width, height, depth] in metres with the front of the prop towards +z.
export const MODEL_SIZE = {
  'range-apc': [6.6, 2.4, 2.9],
  'range-target': [0.84, 1.8, 0.8],
  'range-ammo': [1.5, 1.1, 1.22],
  'range-bunk': [1.92, 1.75, 1.08],
  'range-gunrack': [1.1, 1.5, 0.54],
  'range-tent': [5.05, 2.7, 4.5],
  armchair: [0.95, 0.93, 0.95],
  piano: [1.45, 1.07, 2.1],
  chair: [0.52, 0.97, 0.59],
  plant: [0.96, 1.5, 0.81],
  clock: [0.65, 2.2, 0.45],
  fridge: [0.92, 1.85, 0.85],
  wardrobe: [1.35, 2.1, 0.76],
  barrel: [0.72, 0.96, 0.78],
  tyres: [0.7, 0.9, 0.7],
  statue: [0.67, 2.4, 0.63],
  cart: [2.3, 1.3, 1.41],
  pots: [1.14, 0.9, 1.12],
  coffee: [1.15, 0.48, 0.6],
  lamp: [0.58, 1.6, 0.58],
  dresser: [1.08, 1.2, 0.65],
  bench: [1.47, 0.95, 0.83],
  workbench: [1.66, 1.15, 1.1],
  stove: [0.71, 1.1, 0.57],
  // the Villa's rooms
  bathtub: [0.76, 1.0, 1.42],
  toilet: [0.46, 0.8, 0.7],
  vanity: [0.75, 1.0, 0.33],
  tvunit: [1.16, 1.0, 0.36],
  doublebed: [1.36, 1.0, 1.47],
  kidbed: [1.11, 1.0, 1.72],
  washer: [0.6, 1.15, 0.6],
  cornersofa: [2.95, 1.0, 2.22],
  // the office
  desk: [1.56, 1.2, 0.76],
  officechair: [0.69, 1.1, 0.67],
  sofa: [2.05, 0.8, 0.84],
  meetingtable: [1.3, 0.78, 3.4],
  reception: [2.1, 1.14, 1.6],
  rack: [0.7, 2.0, 1.0],
  vending: [1.0, 1.85, 0.85],
  cooler: [0.46, 1.3, 0.4],
  cabinet: [0.84, 1.6, 0.67],
  copier: [0.76, 1.15, 0.65],
  kitchen: [2.2, 1.4, 0.83],
  planter: [2.13, 1.1, 0.78],
  whiteboard: [1.64, 1.9, 0.78],
  shelf: [1.3, 2.0, 0.43],
  // the metro
  metrobench: [1.77, 0.85, 0.64],
  turnstile: [0.86, 1.0, 1.23],
  ticketmachine: [0.89, 1.8, 0.75],
  bin: [0.41, 0.8, 0.41],
  infostand: [1.02, 2.0, 0.54],
  scrubber: [0.67, 1.1, 1.31],
  // Baikonur
  tankwagon: [8.3, 4.0, 2.45],
  flatcar: [7.8, 1.7, 2.4],
  truck: [2.75, 3.1, 6.77],
  dish: [5.35, 5.0, 3.4],
  genset: [2.15, 1.9, 1.3],
  floodlight: [2.0, 4.4, 3.8],
  console: [1.58, 1.35, 1.11],
  // the ski base
  gondola: [2.12, 3.5, 1.7],
  snowcat: [2.91, 2.3, 5.87],
  snowmobile: [1.28, 1.34, 2.8],
  skirack: [1.88, 1.9, 1.04],
  woodpile: [1.98, 1.4, 1.6],
  snowman: [1.6, 1.8, 1.09],
  picnic: [1.5, 0.9, 1.93],
  fireplace: [2.55, 3.0, 1.59],
  bar: [2.26, 1.4, 1.15],
  snowcannon: [1.5, 2.0, 2.59],
};
// Part of the footprint that stops you, where the model is mostly air (leaves)
const CORE = { plant: 0.42, lamp: 0.5, floodlight: 0.6 };

// Returns place(name, x, z, { turn, y, solid, size }) for one map.
//   turn: quarter turns about the vertical (0 = front towards +z, 1 = towards +x, 2 = -z, 3 = -x)
//   solid: false for things you walk through (chairs tucked under a table, small plants)
//   size: scale of the whole prop
// box(x0, x1, y0, y1, z0, z1) adds the collision box and returns nothing we need.
export function modelPlacer(models, box) {
  // skew: extra turn for the drawing only (a chair left askew); tint: [r, g, b] the model's colours are multiplied by
  return (name, x, z, { turn = 0, y = 0, solid = true, size = 1, skew = 0, tint } = {}) => {
    const [w, h, d] = MODEL_SIZE[name].map((v) => v * size);
    const bw = turn % 2 ? d : w, bd = turn % 2 ? w : d;
    const k = (CORE[name] || 1) / 2;
    if (solid) box(x - bw * k, x + bw * k, y, y + h, z - bd * k, z + bd * k);
    models.push({ name, x, y, z, turn: turn + skew, w, h, d, ...(tint && { tint }) });
  };
}
