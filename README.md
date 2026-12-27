# Silverbox system identification

Can a circuit model keep predicting after the output sensor stops reporting? Fit a nonlinear recurrence, give it 50 initial outputs, then let it run on the input alone. Compare that with a predictor that gets the previous measured output at every step.

```sh
python -ISB run.py --synthetic-only
python -ISB test.py
```

Requires Python 3.12 and Node.js 24 on a little-endian CPU. No package installation, network access or measured data needed. Use `python3.12` if that is your interpreter name. CI checks both runtime versions before running the offline tests. [中文快速上手](docs/zh.md)

![Synthetic error comparison. Before simulation fitting the one-step error is lower. After fitting the free-run error is lower.](docs/synthetic.svg)

**A counterexample to “one step is always easier.”** Before refinement the nonlinear model scores 0.53039 mV one step ahead and 1.27322 mV in free run. After fitting for simulation, the same comparison is **0.02408 vs 0.01298 mV**. Replacing a model's internal history with observations changes its trajectory. The fit optimized one of those trajectories. This reversal holds for the seeded example and makes no general claim about sensors.

## Try to break the evaluation

```sh
python -ISB run.py --synthetic-only --gain 1.2
python -ISB run.py --fault
node src/chart.cjs --check
```

The first command changes only the synthetic drive. Expect roughly 1.808192 → 0.005769 mV free-run RMSE. The second command **must exit 1** with `output leakage after warmup`. It disguises a one-step predictor as a simulator. Replacing its post-warmup observations exposes the mistake. The third command recomputes the chart from the default fit. Run `node src/chart.cjs` to regenerate the SVG.

| Invocation of `run.py` | Expected result |
|---|---|
| `--synthetic-only` | 0 after the synthetic checks, measured evaluation explicitly excluded |
| No arguments | 77 after the example, measured evaluation skipped |
| `--data FILE` or `--data -` | 0 only after both paths pass, with a local ZIP or binary stdin |
| Missing or wrong archive, numerical failure, `--fault` | 1 |
| Invalid arguments, including gain outside 0.6–1.2 | 2 |

The example generates two zero-initialized traces (3,000 fit and 1,000 held out) using seed 106. The held-out trace contributes 950 scores. Inputs are pseudo-random. The target is a **synthetic** cubic feedback system in volts, not a circuit measurement.

```text
y[t] = 1.2 y[t-1] − 0.45 y[t-2] + 0.42 u[t-1] − 9 y[t-1]³
```

The two nonlinear rows use the same 16 input lags, 16 output lags, four cubic terms and two quadratic terms. The squares start at zero. The simulation fit takes up to four damped Gauss–Newton steps with a training-only line search. The linear control uses the same lag depth. See [example generation](src/example.cjs), [ridge initialization](src/fit.cjs) and [recursive sensitivities](src/dynamics.cjs).

**Another way to test a model.** Here, replacing later observations reveals whether a simulator uses outputs it should never see. In the [lock-in experiment](https://github.com/speakershaha/lockin-measurement-lab), moving a fault across the capture boundary changes what the receiver can detect. [Compare the two fault locations](https://speakershaha.github.io/lockin/).

## Optional measured replay

**Keep measured replay logs on this machine. Do not upload the ZIP, console output, scores or logs to GitHub, CI or any other service.** Use an authorized, unchanged [Silverbox archive](https://www.nonlinearbenchmark.org/benchmarks/silverbox) kept outside the project. Replace the example path below. The program never searches for a dataset or downloads one.

```sh
python -ISB run.py --data ../SilverboxFiles.zip
```

The runner verifies the ZIP, fits on development data, checks model and validation fingerprints, then sends the fitted parameters to a separate evaluation process. It prints local aggregate metrics only. The tree contains no recordings, sample fixtures, trained weights or measured score tables.

For local verification, inspect the one-step, rolling 16-step and free-run errors for each model, including tuned linear ARX and cubic controls. Check the tail and worst complete 256-sample window separately. This is a regression on previously seen records. See [protocol, checks and sources](docs/protocol.md).

## Scope and attribution

AI generated the implementation and ran the local CPU checks. Independently reviewed and verified by the project author. No new hardware measurement, instrument calibration, external adoption or benchmark submission is claimed. The optional measurements come from T. Wigren and J. Schoukens, [ECC 2013, pp. 2933–2938](https://doi.org/10.23919/ECC.2013.6669201). The example and SVG are synthetic. No software license has been selected for this project.
