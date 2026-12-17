# Eight ways to forecast downside risk

This experiment asks where the worst 5% of monthly returns begin. The default run generates a daily index with varying volatility and occasional jumps. Everything runs locally. No data feed is required.

Run from the repository root with Python 3.

```sh
python -m pip install -r models/requirements.txt
python models/run.py
python -m unittest discover -s models
```

To use your own index, run `python models/run.py --csv /path/to/levels.csv`. Supply a header of `date,level` with one positive index level per trading day, dates in increasing YYYY-MM-DD order and at least 97 consecutive calendar months. Use completed months and a consistent currency and dividend treatment. The code treats the last supplied close in each month as its month end.

## How to read the output

Each row summarises 36 forecasts. Lower mean loss (`loss_bp`) indicates a more accurate fifth percentile. The [scoring example](../research/) explains the loss and provides a separate paired comparison using observed benchmark scores. The synthetic run uses different inputs.

A breach occurs when the index return falls below the threshold. A well-calibrated fifth percentile would produce 1.8 breaches on average across 36 months. Zero breaches can indicate excessive caution. A true value in `bound` means a fitted volatility parameter reached an optimisation limit.

## Design

[The runner](run.py) reserves the final 36 months and fits each method using either 24 or 60 months immediately before that period. Parameters stay fixed throughout the holdout. GARCH variants update conditional variance using observations available at each forecast date. The other methods retain their initial calibration.

| Method | Implementation |
| --- | --- |
| Historical simulation | Empirical fifth percentile of monthly simple returns |
| GBM | Diffusion with constant volatility |
| Merton | Diffusion plus compensated Poisson jumps |
| Heston | Stochastic variance correlated with the index shock |
| Bates | Stochastic variance and jumps |
| GARCH | Daily conditional variance with Gaussian shocks |
| EGARCH | Log variance with asymmetric responses to shocks |
| Student GARCH | Conditional variance with standardised Student t shocks |

[Diffusion models](factors.py) use four time steps per month. The stochastic variance parameters are fixed scenario inputs. Large moves beyond three sample standard deviations inform jump frequency and size, with jump variance capped at 40% of total variance. [Conditional volatility models](variance.py) use daily log returns and maximum likelihood. Simulated annualised conditional volatility is capped at 200%.

[Forecasts](forecast.py) use 8,000 paths per simulated month, with the seed determined by the forecast month. Simulations apply a 6% annual growth assumption. For Student t log shocks this is a location assumption because the exponential moment is unbounded. Historical simulation uses no assumed growth rate.

Scores depend on the training period, drift assumption, random draws and data quality. A short holdout offers limited evidence about extreme losses. The tests cover timing, matching and numerical checks.
