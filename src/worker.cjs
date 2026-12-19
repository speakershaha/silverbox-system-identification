'use strict';
// Internal binary protocol. The public CLI alone opens files.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { benchmark } = require('./example.cjs');
const { train, replay } = require('./benchmark.cjs');

const encode = value => JSON.stringify(value, null, 2) + '\n';
const hash = value => createHash('sha256').update(value).digest('hex');
const input = readFileSync(0);
let cursor = 0;
function segment(a, end) {
  function channel() {
    const bytes = input.subarray(cursor, cursor + (end - a) * 8);
    assert.equal(bytes.length, (end - a) * 8, 'incomplete input');
    cursor += bytes.length;
    return new Float64Array(Uint8Array.from(bytes).buffer);
  }
  return { a, u: channel(), y: channel() };
}

function main([command, value, flag]) {
  if (command === 'example') {
    const gain = Number(value);
    const rows = benchmark(gain, flag === 'fault');
    if (gain === 1) {
      assert(Math.abs(rows.initial.free - 1.273220616) < 1e-6);
      assert(Math.abs(rows.tuned.free - 0.012981226) < 1e-6);
      assert(rows.initial.one < rows.initial.free && rows.tuned.one > rows.tuned.free);
    }
    console.log('SYNTHETIC | seed 106 | gain', gain, '| 950 scored | RMSE in mV');
    console.table(rows);
    console.log('PASS SYNTHETIC');
  } else if (command === 'fit') {
    const fit = segment(40650, 92650), validation = segment(92650, 105712);
    assert.equal(cursor, input.length);
    const { models, grid } = train(fit, validation);
    assert.equal(hash(encode(grid)),
      'dfe8e0bed53855f0cbbf21cf54b0815402fbb09553a2308e1f2981884a1a35eb',
      'validation fingerprint mismatch');
    assert(!process.stdout.isTTY, 'fit requires an in-memory pipe');
    process.stdout.write(encode(models));
  } else if (command === 'evaluate') {
    cursor = Number(value);
    const models = JSON.parse(input.subarray(0, cursor).toString('utf8'));
    const multi = segment(105712, 127400), arrow = segment(100, 40575);
    assert.equal(cursor, input.length);
    const { table, worse, maxChangePercent } = replay(models, multi, arrow);
    // Joint fingerprint of independent reference scores, without a result fixture.
    const rows = Object.values(table).map(row => [
      ...['multi', 'arrow', 'tail'].flatMap(name =>
        ['free', 'one', 'h16'].map(mode => row[name][mode].toFixed(6))),
      row.worst.toFixed(6), row.start,
    ]);
    assert.equal(hash(JSON.stringify(rows)),
      '244cba4a903252589c016ae9f0394336de62ca789bcfec10b25979b0579a3145',
      'replay fingerprint mismatch');
    console.log('MEASURED | seen-data regression | RMSE in mV');
    for (const id of Object.keys(table)) {
      const { multi, arrow, prefix, tail, worst, start } = table[id];
      console.log(id, JSON.stringify({ multi, arrow, prefixFree: prefix, tail, worst, start }));
    }
    console.log('v2 worse than v1:', worse, '/ 157 windows | maximum change %:', maxChangePercent);
    console.log('PASS MEASURED REGRESSION');
  } else {
    throw Error('Use run.py');
  }
}
try {
  main(process.argv.slice(2));
} catch (e) {
  console.error('FAIL:', e.message);
  process.exitCode = 1;
}
