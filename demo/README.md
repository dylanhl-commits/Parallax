# Parallax — Quantitative Portfolio Analytics & Risk Modelling

Open **Parallax-Demo.html** locally in a modern browser. This demonstration contains the interface, generated data and simulation engine. That file alone is enough to share. It uses a fictional £100,000 starting value and six generic asset classes. It makes no network requests. Reloading resets the simulation inputs.

Select the **eye** next to **Export CSV** to hide amounts across all four tabs. The display replaces sterling values with blurred dots, including chart scales and tooltips. Percentages and chart shapes stay visible. Select the eye again to reveal amounts, edit the monthly addition or export a CSV. When browser storage is available, Parallax remembers only the on/off setting. The switch is a screen privacy aid. The underlying fictional data remains in the HTML file.

## Try it in a minute

1. On **Forecast**, select five years and switch from GBM to Bates. Compare the 5th percentile and the share of paths that fall below paid-in capital. Tick Sample paths to see six trajectories. Move over the chart or focus it and use the arrow keys for monthly values.
2. On **Allocation**, drag a weight and inspect the risk contributions. Select a target drift and apply the minimum variance mix. Return to Forecast to see the effect on the same seeded paths.
3. On **Stress tests**, select a downturn and change one shock. Each bar is a holding’s instantaneous gain or loss in pounds. The starting capital stays fixed across scenarios.
4. **Method** gives the assumptions and model limits. Export CSV downloads a table for the current view. Percentages are decimal fractions in the CSV. Forecast figures use purchasing power at the start when inflation is positive.

## Rebuild and verify

Python 3 and NumPy build the offline file. Node.js is used only for the JavaScript tests. Tested with Python 3.12, NumPy 2.3.5 and Node.js 24.

```sh
python -m pip install numpy==2.3.5
python build.py
python test.py
```

- `build.py` uses three common Gaussian factors plus residual noise to generate 120 monthly observations. It estimates annual covariance, then enumerates active sets to minimise variance at 64 drift targets under long-only and full-investment constraints.
- `engine.js` implements the seeded monthly forecast with four substeps per month, historical-style replay of the synthetic data, variance contributions and instantaneous stress arithmetic.
- `layout.html`, `design.css` and `ui.js` provide the layout, controls, charts and CSV export.
- `test.py` and `test.js` check numerical invariants, reproducibility and simulated interactions using a lightweight DOM stub. The suite checks all four views in privacy mode, the CSV guard, the stored preference, external resources and common identifiers. It does not check browser rendering.

## Model boundaries

The forecast models the portfolio as a single continuously rebalanced process. Its covariance comes from synthetic observations. The sample replay rebalances monthly. The optimiser uses annual base variance and assumed drifts, so its objective excludes jump and stochastic-volatility effects. Costs, tax and fees are omitted. The four forecast models are illustrative and have no market calibration. The results are a programming demonstration and do not support investment decisions.
