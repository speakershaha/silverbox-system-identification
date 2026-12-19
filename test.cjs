'use strict';
const assert = require('node:assert/strict');
const { zeros, ridge, rmse } = require('./src/fit.cjs');
const { tick, simulate, forecast, refine } = require('./src/dynamics.cjs');
const { windows } = require('./src/benchmark.cjs');
const { example, benchmark } = require('./src/example.cjs');

// A one-sample input delay and an independently known impulse response.
const toy = { p: 1, q: 0, w: [0.5, 1, 0] };
const impulse = zeros(400);
impulse[49] = 1;
const result = simulate(toy, impulse, zeros(50));
assert.equal(result[50], 1);
assert.equal(result[51], 0.5);
assert.equal(result[65], 2 ** -15);
assert.throws(() => simulate(toy, impulse, zeros(51)), /exactly 50/);
impulse[49] = 11;
assert(Number.isNaN(simulate(toy, impulse, zeros(50))[50]));
assert.throws(() => ridge({ u: zeros(60), y: zeros(60) }, 2, 0, 1e-5), /constant/);

// The incomplete last window still belongs in the overall RMSE.
const a = zeros(50 + 256 * 2 + 1), b = a.slice();
a.fill(0.001, 50, 306);
a[a.length - 1] = 0.1;
const block = windows(a, b);
assert.equal(block.length, 2);
assert(Math.abs(block[0] - 1) < 1e-12 && block[1] === 0);
assert(rmse(a, b) > 1);

const { train, test } = example();
const { model, path } = refine(ridge(train, 16, 4, 1e-5, 2), train);
assert(path.length > 1 && path.slice(1).every((v, i) => v < path[i]));
const x = zeros(model.w.length), dy = zeros(model.p), t = 70;
tick(model, test.u, test.y, t, x, dy);
for (let j = 0; j < model.p; j++) {
  const evalAt = delta => {
    const y = test.y.slice();
    y[t - 1 - j] += delta;
    return tick(model, test.u, y, t);
  };
  assert(Math.abs((evalAt(1e-7) - evalAt(-1e-7)) / 2e-7 - dy[j]) < 1e-7);
}
for (let j = 0; j < model.w.length; j++) {
  const evalAt = delta => {
    const w = model.w.slice();
    w[j] += delta;
    return tick({ ...model, w }, test.u, test.y, t);
  };
  assert(Math.abs((evalAt(1e-6) - evalAt(-1e-6)) / 2e-6 - x[j]) < 1e-7);
}
for (const h of [0, 1, 16]) {
  const z = forecast(model, test, h);
  assert(z.slice(65).every(Number.isFinite));
  for (const cut of [65, 407, 999]) {
    const u = test.u.slice().fill(1, cut);
    const y = test.y.slice().fill(1, h ? cut - h + 1 : 50);
    assert.deepEqual(z.slice(0, cut + 1), forecast(model, { u, y }, h).slice(0, cut + 1));
  }
}
assert.throws(() => benchmark(1, true), /output leakage/);
console.log('PASS impulse, guard, windows, derivatives, causality and leakage mutation');
