'use strict';
const assert = require('node:assert/strict');
const { WARMUP, ridge, rmse } = require('./fit.cjs');
const { simulate, refine, forecast } = require('./dynamics.cjs');
const { checkFree } = require('./example.cjs');

const BLOCK = 256;
function windows(pred, y, start = WARMUP) {
  const scores = [];
  for (let t = start; t + BLOCK <= y.length; t += BLOCK) {
    scores.push(rmse(pred, y, t, t + BLOCK));
  }
  return scores;
}

function validation(model, data) {
  const z = forecast(model, data);
  const blocks = windows(z, data.y);
  const worst = Math.max(...blocks);
  const start = data.a + WARMUP + blocks.indexOf(worst) * BLOCK;
  let peak = 0, idx = -1, highN = 0, highSum = 0;
  for (let t = WARMUP; t < z.length; t++) {
    assert(Number.isFinite(z[t]), 'validation diverged');
    const e = 1000 * Math.abs(data.y[t] - z[t]);
    if (e > peak) { peak = e; idx = data.a + t; }
    if (Math.abs(data.y[t]) >= 0.15) { highSum += e * e; highN++; }
  }
  const error = rmse(z, data.y);
  const high = highN ? Math.sqrt(highSum / highN) : null;
  const step = rmse(forecast(model, data, 1), data.y);
  let peakDelta = 0, finalDelta = 0;
  for (const delta of [-0.001, 0.001]) {
    const seed = data.y.slice(0, WARMUP);
    seed[WARMUP - 1] += delta;
    const other = simulate(model, data.u, seed);
    for (let t = WARMUP; t < z.length; t++) {
      const change = 1000 * Math.abs(other[t] - z[t]);
      peakDelta = Math.max(peakDelta, change);
      if (t >= z.length - BLOCK) finalDelta = Math.max(finalDelta, change);
    }
  }
  return {
    n: z.length - WARMUP, rmse: error, worst, start, count: blocks.length,
    peak, idx, highN, high, score: error + 0.25 * worst, step, peakDelta, finalDelta,
  };
}

function train(fit, valid) {
  const models = {}, grid = [];
  function consider(id, candidates) {
    let best = Infinity;
    for (const { model, path = [] } of candidates) {
      const row = { id, p: model.p, q: model.q, path, ...validation(model, valid) };
      grid.push(row);
      if (id === 'v2' && !(row.finalDelta < 0.001)) continue;
      if (row.score < best) { models[id] = model; best = row.score; }
    }
    assert(models[id], 'no eligible fit for ' + id);
  }
  // Preselected development-only controls. Do not search again on replay.
  consider('ridge', [{ model: ridge(fit, 32, 0, 1e-3) }]);
  consider('v0', [{ model: ridge(fit, 32, 2, 1e-5) }]);
  consider('ridge1', [{ model: ridge(fit, 32, 0, 1e-9) }]);
  consider('v0step', [{ model: ridge(fit, 32, 2, 1e-9) }]);
  consider('v1', [8, 16].map(p => refine(ridge(fit, p, 2, 1e-5), fit)));
  consider('v2', [2, 4].map(q => refine(ridge(fit, 16, q, 1e-5, 2), fit)));
  return { models, grid };
}

function replay(models, multi, arrow) {
  const table = {}, errors = {};
  for (const [id, model] of Object.entries(models)) {
    const row = table[id] = {};
    for (const [name, data] of Object.entries({ multi, arrow })) {
      const z = checkFree(model, data);
      const one = forecast(model, data, 1), h16 = forecast(model, data, 16);
      function score(start) {
        const first16 = Math.max(start, WARMUP + 15);
        const metrics = {
          free: rmse(z, data.y, start),
          one: rmse(one, data.y, start),
          h16: rmse(h16, data.y, first16),
        };
        assert(Object.values(metrics).every(Number.isFinite), 'non-finite score');
        return metrics;
      }
      row[name] = score(WARMUP);
      if (name === 'arrow') {
        row.prefix = rmse(z, data.y, WARMUP, 32000);
        row.tail = score(32000); // Continue the same trajectory without resets.
        const blocks = errors[id] = windows(z, data.y);
        assert.deepEqual([multi.y.length - WARMUP, z.length - WARMUP,
          z.length - 32000, blocks.length], [21638, 40425, 8475, 157]);
        row.worst = Math.max(...blocks);
        row.start = data.a + WARMUP + BLOCK * blocks.indexOf(row.worst);
      }
    }
  }
  const { v0, v1, v2 } = table;
  for (const row of [v1, v2]) {
    assert(row.tail.free < v0.tail.free && row.arrow.free <= v0.arrow.free &&
      row.worst <= v0.worst && row.multi.free <= v0.multi.free, 'baseline regression');
  }
  const worse = errors.v2.filter((v, i) => v > errors.v1[i]).length;
  assert(v2.tail.free < v1.tail.free && v2.worst > v1.worst && worse > 0,
    'expected tail / worst-window tradeoff absent');
  return { table, worse, maxChangePercent: 100 * (v2.worst / v1.worst - 1) };
}
module.exports = { train, replay, windows };
