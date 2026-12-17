"""Model checks using only the generated example."""
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

from forecast import METHODS, lower_tail
from run import evaluate, load_csv, summary, synthetic


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.levels = synthetic()
        cls.results = evaluate(cls.levels, draws=500)

    def test_matching_horizons(self):
        panel = self.results
        self.assertEqual(set(panel.model), set(METHODS))
        self.assertEqual(set(panel.window), {24, 60})
        self.assertEqual(len(panel), 8 * 2 * 36)
        self.assertTrue((panel.groupby(["window", "model"]).month.nunique() == 36).all())
        self.assertTrue(np.isfinite(panel[["q05", "es05", "score"]]).all().all())
        self.assertTrue((panel.es05 <= panel.q05).all())
        self.assertTrue((panel.score >= 0).all())
        self.assertEqual(len(summary(panel)), 16)

    def test_fixed_historical_threshold(self):
        historical = self.results[self.results.model == "Historical"]
        self.assertTrue((historical.groupby("window").q05.nunique() == 1).all())

    def test_last_close_changes_scores_only(self):
        altered = self.levels.copy()
        altered.iloc[-1] *= 0.5
        replay = evaluate(altered, draws=500)
        pd.testing.assert_frame_equal(
            self.results[["q05", "es05"]], replay[["q05", "es05"]]
        )
        changed = self.results.score != replay.score
        self.assertEqual(changed.sum(), 16)
        self.assertTrue(changed.equals(self.results.month == self.results.month.max()))

    def test_fractional_tail(self):
        q, es = lower_tail(np.arange(24.0))
        self.assertAlmostEqual(q, 1.15)
        self.assertAlmostEqual(es, 0.2 / 1.2)

    def test_csv_and_invalid_inputs(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "example.csv"
            self.levels.to_csv(path, index_label="date")
            series = load_csv(path)
            np.testing.assert_allclose(series, self.levels)
            self.assertTrue(series.index.equals(self.levels.index))
        for bad in (series.iloc[::-1], series.iloc[:500], series * 0, series * np.nan):
            with self.assertRaises(ValueError):
                evaluate(bad, draws=500)


if __name__ == "__main__":
    unittest.main()
