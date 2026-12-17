"""Construct the portable demo using only synthetic inputs in this directory."""
from pathlib import Path
from itertools import combinations
import json
import numpy as np

HERE = Path(__file__).resolve().parent
NAMES = ['World equities', 'Small companies', 'Government bonds',
         'Corporate bonds', 'Gold', 'Cash']
# Annual arithmetic drifts and target volatilities for illustrative sterling assets.
DRIFT = np.array([.070, .087, .034, .045, .038, .024])
SIGMA = np.array([.172, .245, .087, .112, .185, 0])
WEIGHTS = np.array([.36, .12, .24, .12, .10, .06])
LOADINGS = np.array([[.89, .01, -.06], [.82, .18, .08], [-.16, .82, -.05],
                     [.36, .73, -.02], [.02, .17, .78], [0, 0, 0]])


def sample():
    """Simulate ten years of monthly observations in one deterministic experiment."""
    rng = np.random.default_rng(743921)
    residual = np.sqrt(1 - np.square(LOADINGS).sum(axis=1))
    z = rng.normal(size=(120, 3)) @ LOADINGS.T + rng.normal(size=(120, len(NAMES))) * residual
    log_returns = (DRIFT - 0.5 * SIGMA**2) / 12 + SIGMA / np.sqrt(12) * z
    cov = np.cov(log_returns, rowvar=False) * 12
    cov[-1, :] = cov[:, -1] = 0
    return log_returns, cov


def optimal(cov, target):
    """Enumerate active sets for the minimum variance portfolio at a fixed drift."""
    best = None
    if np.isclose(target, DRIFT.min()):
        return np.eye(len(NAMES))[DRIFT.argmin()]
    for size in range(2, len(NAMES)+1):
        for ix in combinations(range(len(NAMES)), size):
            mu = DRIFT[list(ix)]
            if target < mu.min() - 1e-12 or target > mu.max() + 1e-12:
                continue
            constraints = np.vstack([np.ones(size), mu])
            hessian = cov[np.ix_(ix, ix)]
            system = np.block([[hessian, constraints.T], [constraints, np.zeros((2, 2))]])
            answer = np.linalg.solve(system, np.r_[np.zeros(size), 1, target])[:size]
            if answer.min() < -1e-10:
                continue
            w = np.zeros(len(NAMES))
            w[list(ix)] = np.maximum(answer, 0)
            if best is None or w @ cov @ w < best @ cov @ best:
                best = w
    if best is None:
        raise ValueError('No feasible weights')
    return best / best.sum()


def payload():
    returns, cov = sample()
    frontier = [optimal(cov, v) for v in np.linspace(DRIFT.min(), DRIFT.max(), 64)]
    return dict(names=NAMES, drift=DRIFT.tolist(), weights=WEIGHTS.tolist(),
                logs=returns.tolist(), cov=cov.tolist(), frontier=np.array(frontier).tolist(),
                capital=100000, count=5000, seed=7427)


def build():
    source = (HERE / 'layout.html').read_text(encoding='utf8')
    data = json.dumps(payload(), separators=(',', ':'), allow_nan=False)
    for name, content in [('INPUTS', data), ('STYLE', (HERE / 'design.css').read_text()),
                          ('ENGINE', (HERE / 'engine.js').read_text()), ('UI', (HERE / 'ui.js').read_text())]:
        marker = '%%' + name + '%%'
        assert source.count(marker) == 1
        source = source.replace(marker, content)
    (HERE / 'Parallax-Demo.html').write_text(source, encoding='utf8')
    return source


if __name__ == '__main__':
    print('Built Parallax-Demo.html', len(build()), 'characters')
