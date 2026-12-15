/*
 * Runs the 60-storm analysis (analysis-core.js) for a city built live in the page, off the main thread,
 * so the map and panels stay responsive while about 240 full storms are simulated.
 * In: { id, data } with data a packed VoltArk Atlas city. Out: progress messages, then { type: 'done', analysis }.
 */
/* global importScripts */
importScripts('atlas.js?v=10', 'engine.js?v=10', 'analysis-core.js?v=10');
self.onmessage = (e) => {
  const { id, data } = e.data;
  try {
    self.VoltArk.registerCity(self.VoltArkAtlas.unpack(data));
    const t0 = Date.now();
    let last = 0;
    const analysis = self.VoltArkAnalysis.analyze(self.VoltArk, id, (p) => {
      if (Date.now() - last > 250 || p.done === p.total) { last = Date.now(); self.postMessage(Object.assign({ type: 'progress', id }, p)); }
    });
    analysis.generated = `analysis-worker.js in the browser, ${((Date.now() - t0) / 1000).toFixed(0)} s`;
    self.postMessage({ type: 'done', id, analysis });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String((err && err.message) || err) });
  }
};
