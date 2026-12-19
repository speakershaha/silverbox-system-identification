# Measured replay protocol

## Source and boundary

The [benchmark description and Cite section](https://www.nonlinearbenchmark.org/benchmarks/silverbox) describe the Silverbox as an electronic Duffing oscillator with cubic feedback. T. Wigren and J. Schoukens, *Three free data sets for development and benchmarking in nonlinear system identification*, [ECC 2013, pp. 2933–2938](https://doi.org/10.23919/ECC.2013.6669201). See [the authors' technical note](https://drive.google.com/file/d/1EgQGYn1r949VChEhUTRkOe5xToxiFszE/view), abstract, figures 5–6 and conclusion, for intended use and voltage signals.

Obtain the [original ZIP](https://drive.google.com/file/d/17iS-6oBUUgrmiAcrZoG9S5sOaljZnDSy/view) only if permitted. Free download for benchmarking does not establish unrestricted redistribution rights. **Measured replay logs are for this machine only. Do not upload the archive, terminal output, scores or logs.** Keep these outside the source tree. No data license is granted here.

The expected archive is 5,793,999 bytes. The local SHA-256 fingerprint identifies the exact tested bytes, including ZIP metadata. It is not a publisher signature.

```text
2398dda503ac4c30f46c7a1ba09d8a8864d001cc71bbeb59f207a054cc592d8c
```

[run.py](../run.py) reads only the pinned archive's SNLS80mV.mat in memory. Its narrow MAT reader checks little-endian v5 matrix tags, channel names, dimensions and type. Both channels contain 131,072 paired doubles in volts at 610.35 Hz. V1 is the input, V2 the output. The extra Schroeder recording is unused.

## Data flow

The [official loader](https://github.com/MaartenSchoukens/nonlinear_benchmarks/blob/master/nonlinear_benchmarks/benchmarks.py) supplies the split in `Silverbox` under `test_arrow_full` and `multisine`. The [submission example](https://github.com/MaartenSchoukens/nonlinear_benchmarks/blob/master/submission_examples/silverbox.py) defines initialization and mV scoring. This implementation follows those boundaries independently and adds diagnostics. No official submission is generated.

| Zero-based, end exclusive | Purpose | Scored or fitted rows |
|---|---|---:|
| [40650, 92650) | Fit, including feature scaling | 51,950 |
| [92650, 105712) | Development validation | 13,012 |
| [105712, 127400) | Later multisine | 21,638 |
| [100, 40575) | Full arrow, earlier in the recording | 40,425 |
| [100, 32100) | Arrow prefix | 31,950 |
| [32100, 40575) | Arrow tail, continuous state | 8,475 |

The fit/validation boundary is local. No lag crosses an independent segment boundary. The training process gets only the first two rows of the table. It returns parameters through an in-memory pipe. The archive is never extracted. The evaluation process receives the parameters and replay segments only. Arrow subsets are dependent and do not count as extra trials.

- **Free run** uses 50 initial outputs and thereafter only predicted history. All input features precede the target. Changing any subsequent output must leave predictions unchanged.
- **One step** uses measured outputs through t−1. Rolling **16 steps** uses measured outputs through t−16 and known inputs through t−1. The first 16-step target has relative index 65, giving 21,623 multisine and 40,410 arrow scores. Tail scoring continues from the prefix and retains all 8,475 points. These diagnostics do not replace free simulation.
- **Worst window** takes the maximum RMSE over 157 consecutive, non-overlapping 256-point blocks starting at index 150, without state resets. The last 233 points still count in full and tail RMSE. Each model may peak in a different block.

## Controls, selection and failures

The [model comparison](../src/benchmark.cjs) reuses fixed development-only baseline choices. The original search considered lag depths 2, 4, 8, 12, 20, 32 and standardized ridge penalties 1e−9, 1e−7, 1e−5, 1e−3. Baseline coefficients are fitted anew. The search itself is not repeated.

| Output key | Fit |
|---|---|
| ridge / ridge1 | 32 lags per channel, linear ARX, penalties 1e−3 / 1e−9 |
| v0 / v0step | Same depth plus two centered cubes, penalties 1e−5 / 1e−9 |
| v1 | Cubic initialization, 8 or 16 lags, then whole-trajectory refinement |
| v2 | 16 lags, two or four centered cubes and two centered squares, then refinement |

The second control in each pair was selected for one-step prediction. For v1/v2, minimize validation free-run RMSE plus 0.25 times worst complete-window RMSE. Both start with penalty 1e−5 and use sensitivity columns scaled by their Euclidean norms, damping 1e−5 and trial multipliers 1, 0.5, 0.25. Only improving training steps are accepted. For v2, perturb the last initialization output by ±1 mV. The maximum change in the last 256 validation predictions must be below 0.001 mV. Neither that diagnostic nor the 10 V numerical guard proves global stability.

The worker checks byte-exact fingerprints of the fitted parameters and validation record. A joint digest checks the six models' three horizons on the multisine, arrow and tail plus their worst arrow RMSE and start positions. RMSE values are formatted to six decimals in mV for that digest. The local regression checks use unrounded values for comparisons against v0 and between v1 and v2. Inspect the local exit status and diagnostic output before accepting a run.

Tested locally with little-endian Windows, CPython 3.12.16 and Node.js 24.23.0. Different floating-point implementations can fail byte-exact checks. Keep the mismatch, check versions and file identity, and do not replace a fingerprint to turn a failure into a pass. CI exercises synthetic, malformed-input and numerical checks only.
