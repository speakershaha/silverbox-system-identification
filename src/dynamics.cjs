'use strict';
const assert = require('node:assert/strict');
const { WARMUP, zeros, solve, rmse } = require('./fit.cjs');

// Optional buffers contain the direct parameter and past-output derivatives.
function tick(model, u, history, t, features, feedback) {
  const { p, q, square = 0, center, w } = model;
  let value = w.at(-1);
  for (let j = 0; j < p; j++) {
    const a = history[t - 1 - j], b = u[t - 1 - j];
    value += w[j] * a + w[p + j] * b;
    if (features) {
      features[j] = a;
      features[p + j] = b;
      feedback[j] = w[j];
    }
  }
  for (let j = 0; j < q; j++) {
    const x = history[t - 1 - j] - center, k = 2 * p + j;
    value += w[k] * x ** 3;
    if (features) {
      features[k] = x ** 3;
      feedback[j] += w[k] * 3 * x * x;
    }
  }
  for (let j = 0; j < square; j++) {
    const x = history[t - 1 - j] - center, k = 2 * p + q + j;
    value += w[k] * x * x;
    if (features) {
      features[k] = x * x;
      feedback[j] += w[k] * 2 * x;
    }
  }
  if (features) features[w.length - 1] = 1;
  return Number.isFinite(value) && Math.abs(value) <= 10 ? value : NaN;
}

// The interface enforces that free simulation cannot see post-warmup outputs.
function simulate(model, u, seed) {
  assert.equal(seed.length, WARMUP, 'expected exactly 50 initial outputs');
  const z = zeros(u.length);
  z.set(seed);
  for (let t = WARMUP; t < u.length; t++) z[t] = tick(model, u, z, t);
  return z;
}

function forecast(model, { u, y }, horizon = 0) {
  if (horizon === 0) return simulate(model, u, y.slice(0, WARMUP));
  assert(Number.isInteger(horizon) && horizon > 0 && horizon <= u.length - WARMUP);
  const z = zeros(u.length).fill(NaN), history = zeros(u.length);
  for (let t = WARMUP + horizon - 1; t < u.length; t++) {
    const from = t - horizon + 1;
    history.set(y.subarray(from - model.p, from), from - model.p);
    for (let k = from; k <= t; k++) history[k] = tick(model, u, history, k);
    z[t] = history[t];
  }
  return z;
}

// Forward sensitivities: direct features + feedback times previous sensitivities.
// Only p past rows are needed. The observed initial state has zero derivative.
function direction(model, { u, y }, damping) {
  const p = model.p, n = model.w.length;
  const ring = Array.from({ length: p + 1 }, () => zeros(n));
  const gram = Array.from({ length: n }, () => zeros(n));
  const rhs = zeros(n), features = zeros(n), feedback = zeros(p), z = zeros(y.length);
  z.set(y.slice(0, WARMUP));
  for (let t = WARMUP; t < u.length; t++) {
    z[t] = tick(model, u, z, t, features, feedback);
    const g = ring[t % ring.length];
    g.set(features);
    for (let k = 1; k <= p; k++) {
      const prev = ring[(t - k) % ring.length];
      for (let j = 0; j < n; j++) g[j] += feedback[k - 1] * prev[j];
    }
    for (let i = 0; i < n; i++) {
      rhs[i] += g[i] * (y[t] - z[t]);
      for (let j = 0; j <= i; j++) gram[i][j] += g[i] * g[j];
    }
  }
  const scale = gram.map((row, i) => Math.sqrt(row[i]));
  for (let i = 0; i < n; i++) {
    rhs[i] /= scale[i];
    for (let j = 0; j <= i; j++) {
      const v = gram[i][j] / (scale[i] * scale[j]);
      gram[j][i] = gram[i][j] = v + (i === j ? damping : 0);
    }
  }
  return solve(gram, rhs).map((v, i) => v / scale[i]);
}

function refine(model, train) {
  const loss = m => rmse(forecast(m, train), train.y);
  const path = [loss(model)];
  assert(Number.isFinite(path[0]), 'unstable initialization');
  for (let i = 0; i < 4; i++) {
    const dx = direction(model, train, 1e-5);
    for (const step of [1, 0.5, 0.25]) {
      const trial = { ...model, w: model.w.map((v, j) => v + step * dx[j]) };
      const next = loss(trial);
      if (next < path.at(-1)) {
        model = trial;
        path.push(next);
        break;
      }
    }
    if (path.length === i + 1) break;
  }
  return { model, path };
}
module.exports = { simulate, forecast, tick, refine };
