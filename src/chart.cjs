'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { benchmark } = require('./example.cjs');

function chart() {
  const data = benchmark(1);
  const ink = '#132f45', muted = '#486277', one = '#235396', free = '#b4451b';
  const x = v => (234 + (Math.log10(v) + 2) * 129).toFixed(2);
  const out = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 380" role="img" aria-labelledby="title desc">',
    '<title id="title">Does output feedback always lower error?</title>',
    '<desc id="desc">Synthetic held-out errors on a logarithmic scale. After simulation fitting, free run beats one-step prediction.</desc>',
    '<rect width="920" height="380" rx="16" fill="#f8fafc"/>',
    '<g font-family="Arial, Helvetica, sans-serif">',
  ];
  function text(x, y, label, size = 16, color = ink, weight = 400, align = 'start') {
    out.push('<text x="' + x + '" y="' + y + '" font-size="' + size +
      '" fill="' + color + '" font-weight="' + weight + '" text-anchor="' + align +
      '">' + label + '</text>');
  }
  function mark(x, y, square) {
    out.push(square
      ? '<rect x="' + (x - 6) + '" y="' + (y - 6) + '" width="12" height="12" fill="' + free + '"/>'
      : '<circle cx="' + x + '" cy="' + y + '" r="7" fill="' + one + '"/>');
  }
  text(30, 34, 'SYNTHETIC     /     950 SCORED SAMPLES', 13, muted, 700);
  text(30, 74, 'The error ordering reverses after fitting for simulation', 27, ink, 700);
  text(30, 112, 'Model', 15, muted, 700);
  text(234, 112, 'RMSE in mV  ·  log scale  ·  lower is better', 15, muted);
  mark(673, 107, false); text(688, 112, 'One step', 15, one, 700);
  mark(802, 107, true); text(817, 112, 'Free run', 15, free, 700);
  out.push('<rect x="16" y="239" width="888" height="56" rx="8" fill="#e4f3ef"/>');
  for (const tick of [0.01, 0.1, 1, 10]) {
    out.push('<path d="M' + x(tick) + ' 130v165" stroke="#c8d6df" stroke-dasharray="3 4"/>');
    text(x(tick), 318, tick, 15, muted, 400, 'middle');
  }
  ['linear', 'initial', 'tuned'].forEach((key, i) => {
    const y = 155 + i * 56, row = data[key];
    text(30, y + 6, ['Linear ridge', 'Nonlinear ridge', 'Simulation fit'][i], 18, ink, 700);
    out.push('<path d="M' + x(row.one) + ' ' + y + 'H' + x(row.free) +
      '" stroke="#8ca4b2" stroke-width="3"/>');
    mark(x(row.one), y, false); mark(x(row.free), y, true);
    text(758, y + 6, row.one.toFixed(5), 18, one, 700, 'end');
    text(884, y + 6, row.free.toFixed(5), 18, free, 700, 'end');
  });
  text(30, 357, 'Same held-out drive  /  50 initial outputs  /  seed 106  /  no measured data', 16, muted);
  return out.concat('</g>', '</svg>', '').join('\n');
}

if (require.main === module) {
  const target = path.join(__dirname, '..', 'docs', 'synthetic.svg');
  if (process.argv[2] === '--check') {
    if (fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== chart()) {
      throw Error('synthetic.svg differs from the computed result');
    }
    console.log('PASS chart');
  } else if (process.argv.length === 2) {
    fs.writeFileSync(target, chart());
  } else {
    throw Error('Expected no arguments or --check');
  }
}
