"""Eight one-month downside forecasts on a synthetic or user-supplied index."""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from forecast import DRAWS, METHODS, TAIL, forecast

WINDOWS = (24, 60)
HOLDOUT = 36
SEED = 162026


def synthetic():
    """Generate 97 calendar months of weekday closes with changing volatility."""
    dates = pd.bdate_range("2017-12-01", "2025-12-31")
    rng = np.random.default_rng(1009)
    shocks = rng.standard_normal(len(dates))
    jumps = rng.binomial(1, 0.009, len(dates)) * rng.normal(-0.012, 0.031, len(dates))
    daily = np.empty(len(dates))
    variance = 0.0001
    for i, z in enumerate(shocks):
        surprise = np.sqrt(variance) * z + jumps[i]
        daily[i] = 0.0002 + surprise
        variance = 0.000003 + 0.06 * surprise**2 + 0.91 * variance
    return pd.Series(100 * np.exp(daily.cumsum()), index=dates, name="level")


def load_csv(path):
    data = pd.read_csv(path)
    if set(data) != {"date", "level"}:
        raise ValueError("Expected a CSV with exactly the columns date and level")
    dates = pd.to_datetime(data["date"], format="%Y-%m-%d")
    return pd.Series(data["level"].to_numpy(dtype=float), index=dates, name="level")


def evaluate(levels, draws=DRAWS):
    """Fit once, then forecast each month before observing its return."""
    dates = levels.index
    if not (isinstance(dates, pd.DatetimeIndex) and dates.is_unique
            and dates.is_monotonic_increasing and dates.notna().all()
            and (levels > 0).all() and np.isfinite(levels).all()):
        raise ValueError("Supply unique dates in increasing order and positive finite levels")
    months = dates.to_period("M")
    ends = np.flatnonzero(~months.duplicated(keep="last"))
    calendar = months[ends]
    needed = max(WINDOWS) + HOLDOUT + 1
    if len(ends) < needed or (np.diff(calendar.asi8) != 1).any():
        raise ValueError(f"Provide at least {needed} consecutive calendar months")
    daily = np.diff(np.log(levels.to_numpy(dtype=float)))
    monthly = levels.iloc[ends].pct_change(fill_method=None).to_numpy()
    split = len(calendar) - HOLDOUT
    fit_end = split - 1
    cutoff = ends[fit_end]
    rows = []
    for window in WINDOWS:
        start = ends[fit_end - window]
        training = daily[start:cutoff]
        if len(training) < 60 or training.std() < 1e-9:
            raise ValueError("Use varying daily levels for the training history")
        annual = len(training) * 365.2425 / (dates[cutoff] - dates[start]).days
        trailing = monthly[fit_end - window + 1:fit_end + 1]
        frozen = {}
        for i in range(split, len(calendar)):
            # Advance conditional variance only through the prior month's close.
            observed = daily[ends[i - 2]:ends[i - 1]] if i > split else None
            seed = SEED + int(calendar[i].strftime("%Y%m"))
            for model in METHODS:
                (q, es), state, cap = forecast(
                    model, training, trailing, annual, frozen.get(model), observed, seed, draws
                )
                frozen[model] = state
                actual = monthly[i]
                hit = int(actual < q)
                rows.append(dict(
                    window=window, month=str(calendar[i]), model=model,
                    q05=q, es05=es, breach=hit, score=(TAIL - hit) * (actual - q),
                    at_bound=bool(state.get("at_bound", False)), cap_rate=cap,
                ))
    return pd.DataFrame(rows)


def summary(rows):
    result = rows.groupby(["window", "model"], as_index=False).agg(
        breaches=("breach", "sum"), loss_bp=("score", "mean"), bound=("at_bound", "max")
    )
    result["loss_bp"] *= 10_000
    return result.sort_values(["window", "loss_bp"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, help="Daily observations with date and level columns")
    args = parser.parse_args()
    try:
        levels = load_csv(args.csv) if args.csv else synthetic()
        rows = evaluate(levels)
    except (ValueError, OSError, ArithmeticError) as exc:
        parser.error(str(exc))
    print("Local CSV" if args.csv else "Synthetic index | fixed seed")
    print(f"Holdout {rows.month.min()} to {rows.month.max()} | {HOLDOUT} one-month forecasts per fit")
    print(summary(rows).to_string(index=False, float_format="{:.4f}".format))
    print("Lower loss is better. A bound flag marks a variance fit at a parameter limit.")


if __name__ == "__main__":
    main()
