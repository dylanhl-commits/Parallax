"""Run from the project root with python -m unittest discover -s research."""

import tempfile
import unittest
from pathlib import Path

import numpy as np

from compare import DATA, block_indices, compare, load_scores


class ScoreTests(unittest.TestCase):
    def test_benchmark(self):
        expected = {
            24: [40.94841123, 43.39933152, 2.45092029, -8.68855722, 9.78607244],
            60: [44.30510304, 44.30320776, -0.00189528, -6.62573424, 4.29524361],
        }
        indices = block_indices()
        for window, scores in load_scores().items():
            with self.subTest(window=window):
                np.testing.assert_allclose(
                    compare(scores, indices), expected[window], rtol=0, atol=1e-7
                )

    def test_blocks_wrap_and_preserve_pairs(self):
        indices = block_indices()
        self.assertEqual(indices.shape, (10_000, 36))
        blocks = indices.reshape(-1, 6)
        self.assertTrue((np.diff(blocks, axis=1) % 36 == 1).all())
        self.assertTrue((np.diff(blocks, axis=1) == -35).any())
        scores = np.arange(36.0)
        identical = np.column_stack([scores, scores])
        np.testing.assert_array_equal(compare(identical, indices)[2:], [0, 0, 0])

    def test_incomplete_or_invalid_panel(self):
        rows = DATA.read_text(encoding="utf-8").splitlines()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "invalid.csv"
            invalid = [*rows[:-1], rows[-1].rsplit(",", 1)[0] + ",nan"]
            for case in (rows[:-1], rows + [rows[1]], invalid):
                path.write_text("\n".join(case), encoding="utf-8")
                with self.assertRaises(ValueError):
                    load_scores(path)


if __name__ == "__main__":
    unittest.main()
