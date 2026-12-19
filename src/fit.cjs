'use strict';
const assert = require('node:assert/strict');

const WARMUP = 50;
const zeros = n => new Float64Array(n);
const mean = a => a.reduce((sum, v) => sum + v, 0) / a.length;

function rmse(pred, y, start = WARMUP, end = y.length) {
  assert(start < end && end <= y.length && end <= pred.length);
  let sum = 0;
  for (let t = start; t < end; t++) sum += (pred[t] - y[t]) ** 2;
  return 1000 * Math.sqrt(sum / (end - start));
}

// Small positive definite systems only. Reject a bad pivot instead of adding jitter.
function solve(matrix, rhs) {
  const n = rhs.length, lower = Array.from(rhs, () => zeros(n)), x = zeros(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let v = matrix[i][j];
      for (let k = 0; k < j; k++) v -= lower[i][k] * lower[j][k];
      lower[i][j] = i === j ? Math.sqrt(v) : v / lower[j][j];
    }
    assert(lower[i][i] > 0 && Number.isFinite(lower[i][i]), 'singular fit');
    let residual = rhs[i];
    for (let j = 0; j < i; j++) residual -= lower[i][j] * x[j];
    x[i] = residual / lower[i][i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let residual = x[i];
    for (let j = i + 1; j < n; j++) residual -= lower[j][i] * x[j];
    x[i] = residual / lower[i][i];
  }
  return x;
}

// Standardize on fit rows only. Weight order: y lags, u lags, centered cubes,
// optional centered squares (initialized at zero), then an unpenalized intercept.
function ridge({ u, y }, p, q, lambda, square = 0) {
  assert(p <= WARMUP && p >= Math.max(1, q, square) && u.length === y.length);
  const center = mean(y), target = y.subarray(WARMUP), offset = mean(target);
  const lag = (a, k) => a.subarray(WARMUP - k, a.length - k);
  const columns = [];
  for (const a of [y, u]) {
    for (let k = 1; k <= p; k++) columns.push(lag(a, k));
  }
  for (let k = 1; k <= q; k++) columns.push(lag(y, k).map(v => (v - center) ** 3));

  function product(a, b) {
    let result = 0;
    for (let i = 0; i < target.length; i++) result += a[i] * b[i];
    return result / target.length;
  }
  const mu = columns.map(mean);
  const z = columns.map((a, i) => a.map(v => v - mu[i]));
  const sd = z.map(a => Math.sqrt(product(a, a)));
  assert(sd.every(v => v > 0), 'constant feature');
  const gram = z.map((a, i) => z.map((b, j) =>
    product(a, b) / (sd[i] * sd[j]) + (i === j ? lambda : 0)));
  const response = target.map(v => v - offset);
  const beta = solve(gram, z.map((a, i) => product(a, response) / sd[i]));
  const w = Array.from(beta, (v, i) => v / sd[i]);
  const bias = offset - w.reduce((s, v, i) => s + v * mu[i], 0);
  w.push(...Array(square).fill(0), bias);
  const model = { p, q, lambda, center, w };
  if (square) model.square = square;
  return model;
}

module.exports = { WARMUP, zeros, rmse, solve, ridge };
