# Did GARCH improve one-month downside forecasts?

For the S&P 500 total return index in sterling, the two methods were effectively tied with five years of training data. With two years of training data, historical simulation scored better on average. **Neither comparison establishes a clear winner.** Both 95% intervals include zero.

## Reproduce the comparison

Run these commands from the repository root with Python 3 and NumPy. The calculation was checked with NumPy 2.3.5.

```sh
python -m pip install numpy
python research/compare.py
python -m unittest discover -s research
```

[The input](scores.csv) contains one pair of monthly forecast losses per training window for December 2023 through November 2026. The same 36 months appear in both windows. The script reproduces the score comparison and uncertainty intervals from these losses. It does not reconstruct the index series or refit the models.

| Training window | Historical loss | GARCH loss | GARCH minus historical | 95% interval for the difference |
| --- | ---: | ---: | ---: | ---: |
| 24 months | 40.95 | 43.40 | +2.4509 | −8.69 to +9.79 |
| 60 months | 44.31 | 44.30 | −0.0019 | −6.63 to +4.30 |

All figures are in basis points of quantile loss. Lower is better. Differences use unrounded values. A negative difference favours GARCH.

## What was measured

The underlying series was the S&P 500 Total Return index (`^SP500TR`), sourced from Yahoo Finance and converted to sterling. Daily observations use an exchange rate from the same date or, where necessary, a prior close up to five days earlier. The comparison uses month-end returns and includes reinvested distributions. Currency timing and later vendor revisions can affect the result.

Each model forecast the fifth percentile of the following month's simple return. Historical simulation used the empirical fifth percentile of monthly returns. GARCH estimated volatility from daily log returns and used 8,000 simulated paths per forecast. Both fits ended on 30 November 2023. The historical threshold then stayed fixed. GARCH coefficients stayed fixed too, but the variance estimate updated as new returns became available.

For a return `r` and forecast `q`, the score is `0.95 × (q − r)` when the return falls below the forecast and `0.05 × (r − q)` otherwise. Multiplying by 10,000 expresses the loss in basis points. A lower score rewards a better forecast of the downside threshold. It says nothing about trading profits.

The code subtracts the historical loss from the GARCH loss in each month. Each of 10,000 bootstrap draws samples six blocks of six consecutive differences, with replacement. Blocks that pass the final month wrap back to the first. The interval uses the 2.5th and 97.5th percentiles of the resampled means.

## Limits

This is a retrospective comparison. A calibrated 5% threshold would see only 1.8 breaches on average in 36 months. The 24-month GARCH fit also reached a parameter bound. The intervals reflect variation in the observed monthly scores, leaving uncertainty from model fitting and simulation unmeasured. Longer evaluation periods and different market regimes could change the ranking.
