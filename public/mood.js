// The mood of each map: its own colour grade, on top of its own light.
//
// Everything on screen goes through the same film step (look.js, lookGrade); these are the numbers
// that step uses on each map. Changing a mood costs nothing in speed: they are a few multiplications
// per pixel, the same number on every map.
//
// tone:  [saturation, contrast, vignette]   1 = colours as lit, 0.3 = the usual contrast, 0.34 = the usual dark corners
// shade: colour the shadows are pushed towards (1,1,1 = left alone)
// lit:   colour the bright parts are pushed towards
// tint:  white balance of the whole picture, applied to the light before the film curve
// fade:  colour mixed into the blacks, like old film or cold air (0,0,0 = pure black stays black)
// expo:  overall brightness (1 = as before)
export const MOODS = {
  // golden evening on a green estate: warm lights against blue-green shadows, rich colour
  villa: { tone: [1.36, 0.3, 0.34], shade: [0.86, 0.98, 1.16], lit: [1.1, 1.0, 0.88], tint: [1.03, 1.0, 0.97], fade: [0, 0, 0], expo: 1 },
  // heat: everything is baked amber, even the shadows are warm, colours are bleached by the sun
  desert: { tone: [1.16, 0.36, 0.3], shade: [1.04, 0.98, 0.9], lit: [1.08, 1.01, 0.86], tint: [1.06, 1.0, 0.9], fade: [0.035, 0.025, 0.012], expo: 1.06 },
  // a ruin under heavy clouds: grey-green, little colour, hard contrast, dark corners
  fort: { tone: [0.92, 0.38, 0.46], shade: [0.9, 1.02, 1.04], lit: [0.98, 1.0, 0.98], tint: [0.95, 1.0, 1.03], fade: [0.012, 0.02, 0.02], expo: 0.95 },
  // underground: amber lamp light, greenish dark, the far end of the hall sinks away
  metro: { tone: [1.2, 0.34, 0.5], shade: [0.88, 1.0, 1.04], lit: [1.12, 1.0, 0.84], tint: [1.04, 1.0, 0.94], fade: [0.01, 0.012, 0.01], expo: 1 },
  // glass and steel: clean, cool, sharp, hardly any vignette
  office: { tone: [1.02, 0.34, 0.24], shade: [0.92, 0.99, 1.1], lit: [0.98, 1.0, 1.04], tint: [0.94, 1.0, 1.07], fade: [0, 0, 0], expo: 1 },
  // frost: steel blue, pale colours, blue haze in the blacks
  ski: { tone: [0.95, 0.3, 0.42], shade: [0.8, 0.93, 1.24], lit: [0.98, 1.0, 1.03], tint: [0.93, 0.99, 1.08], fade: [0.015, 0.025, 0.045], expo: 1 },
  // sunset over the steppe, shot on old film: slightly faded blacks, orange lights and lilac shadows
  baikonur: { tone: [1.12, 0.3, 0.4], shade: [1.0, 0.95, 1.06], lit: [1.1, 1.0, 0.88], tint: [1.05, 1.0, 0.94], fade: [0.026, 0.018, 0.016], expo: 1 },
  // a clear noon on the training ground: plain and honest, so targets read well
  range: { tone: [1.2, 0.3, 0.28], shade: [0.96, 0.99, 1.06], lit: [1.02, 1.0, 0.98], tint: [1, 1, 1], fade: [0, 0, 0], expo: 1 },
};
// a map without a mood of its own gets the game's first look: golden hour
export const moodOf = (id) => MOODS[id] || MOODS.villa;
