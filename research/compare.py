"""Compare monthly 5% quantile forecasts from the Parallax benchmark."""

import csv
from pathlib import Path

import numpy as np

DATA = Path(__file__).with_name("scores.csv")
MONTHS = np.arange("2023-12", "2026-12", dtype="datetime64[M]").astype(str)
WINDOWS = (24, 60)
SEED = 162026
BLOCK = 6
DRAWS = 10_000


def load_scores(path=DATA):
    """Return two ordered panels, each with historical and GARCH losses in bp."""
    rows = {}
    with path.open(encoding="utf-8", newline="") as stream:
        reader = csv.reader(stream)
        if next(reader, None) != ["window_months", "month", "historical_bp", "garch_bp"]:
            raise ValueError("Unexpected score columns")
        for window, month, hist, garch in reader:
            key = int(window), month
            pair = np.array([hist, garch], dtype=float)
            if key in rows or not np.isfinite(pair).all() or (pair < 0).any():
                raise ValueError(f"Duplicate month or invalid loss at {key}")
            rows[key] = pair
    if set(rows) != {(window, m) for window in WINDOWS for m in MONTHS}:
        raise ValueError("Expected exactly 36 matched months per window")
    return {w: np.stack([rows[w, m] for m in MONTHS]) for w in WINDOWS}


def block_indices():
    """Take six random starts per draw and wrap each six-month block at year three."""
    n = len(MONTHS)
    rng = np.random.default_rng(SEED)
    starts = rng.integers(n, size=(DRAWS, n // BLOCK, 1))
    return ((starts + np.arange(BLOCK)) % n).reshape(DRAWS, n)


def compare(scores, indices):
    """Negative differences favour GARCH. Pair by month before resampling."""
    historical, garch = scores.T
    gap = garch - historical
    replicates = gap[indices].mean(axis=1)
    low, high = np.quantile(replicates, [0.025, 0.975])
    return historical.mean(), garch.mean(), gap.mean(), low, high


if __name__ == "__main__":
    indices = block_indices()
    print("5% quantile loss in bp | December 2023 to November 2026")
    print("Fit      Historical     GARCH    GARCH minus historical    95% interval")
    for window, scores in load_scores().items():
        hist, garch, gap, lo, hi = compare(scores, indices)
        print(f"{window}m      {hist:10.2f}  {garch:8.2f}   {gap:+14.4f}          [{lo:+.2f}, {hi:+.2f}]")
