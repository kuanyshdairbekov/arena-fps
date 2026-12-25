// Builds the bots' navigation graphs ahead of time (see nav-cache.js). Runs after `npm install`,
// so the server starts at once and never has to stop a match to build one.
// A failure here must not fail the install: the server then builds a graph when it first needs it.
try {
  const { MAPS } = await import('../public/map.js');
  const { bakeNav } = await import('../nav-cache.js');
  for (const id of Object.keys(MAPS)) {
    const t = Date.now();
    console.log(bakeNav(id) ? `nav graph [${id}] built in ${Date.now() - t} ms` : `nav graph [${id}] is up to date`);
  }
} catch (e) {
  console.log(`nav graphs not built: ${e.message}`);
}
