'use strict';
const assert = require('node:assert/strict');
const { WARMUP, zeros, ridge, rmse } = require('./fit.cjs');
const { forecast, refine } = require('./dynamics.cjs');

// Two disjoint, zero-initialized traces on one deterministic drive stream.
function example(gain = 1) {
  assert(gain >= 0.6 && gain <= 1.2);
  let state = 106;
  function sequence(length) {
    const u = zeros(length), y = zeros(length);
    for (let t = 0; t < length; t++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      u[t] = gain * 0.14 * (2 * state / 2 ** 32 - 1);
      if (t >= 2) {
        y[t] = 1.2 * y[t - 1] - 0.45 * y[t - 2]
          + 0.42 * u[t - 1] - 9 * y[t - 1] ** 3;
      }
    }
    return { u, y };
  }
  return { train: sequence(3000), test: sequence(1000) };
}

function checkFree(model, record, fault = false) {
  const run = d => {
    if (!fault) return forecast(model, d);
    // Impersonate a free run: retain its warmup, then read measured history.
    const injected = forecast(model, d, 1);
    injected.set(d.y.subarray(0, WARMUP));
    return injected;
  };
  const z = run(record);
  assert(z.every(Number.isFinite), 'unstable trajectory');
  const altered = run({ u: record.u, y: record.y.slice().fill(0.01, WARMUP) });
  assert(z.subarray(WARMUP).every((v, i) => v === altered[i + WARMUP]),
    'output leakage after warmup');
  const cut = 407;
  const changed = run({ u: record.u.slice().fill(-0.01, cut), y: record.y });
  assert.deepEqual(z.slice(0, cut + 1), changed.slice(0, cut + 1), 'input lookahead');
  return z;
}

function benchmark(gain, fault = false) {
  const { train, test } = example(gain);
  const initial = ridge(train, 16, 4, 1e-5, 2);
  const tuned = refine(initial, train).model;
  const linear = ridge(train, 16, 0, 1e-5);
  const results = {};
  for (const [name, model] of Object.entries({ linear, initial, tuned })) {
    const z = checkFree(model, test, fault);
    results[name] = {
      one: rmse(forecast(model, test, 1), test.y),
      free: rmse(z, test.y),
    };
  }
  assert(!fault, 'fault escaped detector');
  assert(results.tuned.free < results.initial.free, 'no free-run improvement');
  return results;
}
module.exports = { example, benchmark, checkFree };
