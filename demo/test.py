"""Check reproducibility, synthetic inputs, efficient frontier and portable JS."""
import json
import re
import subprocess
import numpy as np
from build import HERE, build, payload

data = payload()
obs, cov, weights = (np.asarray(data[key]) for key in ('logs', 'cov', 'frontier'))
assert obs.shape == (120, 6) and weights.shape == (64, 6)
assert data['capital'] == 100000 and len(data['names']) == 6
assert min(np.linalg.eigvalsh(cov)) >= -1e-12
np.testing.assert_allclose(cov, np.cov(obs, rowvar=False) * 12, atol=1e-12)
np.testing.assert_allclose(weights.sum(axis=1), 1)
assert weights.min() >= 0
np.testing.assert_allclose(weights @ data['drift'], np.linspace(.024, .087, 64))
variances = np.sum(weights * (weights @ cov), axis=1)
assert np.all(np.diff(variances, 2) >= -1e-10)
# Compare each solution with every feasible two-asset mix.
for w, var in zip(weights, variances):
    for i, u in enumerate(data['drift']):
        for j, v in enumerate(data['drift']):
            if u >= v:
                continue
            t = (w @ data['drift'] - u) / (v - u)
            if 0 <= t <= 1:
                pair = np.zeros(6)
                pair[i], pair[j] = 1-t, t
                assert var <= pair @ cov @ pair + 1e-10

source = build()
assert build() == source
assert '%%' not in source
assert "default-src 'none'" in source
# Permit only the eye button's single boolean preference in browser storage.
checked = source.replace('localStorage.getItem(privacyKey)', '').replace(
    "localStorage.setItem(privacyKey,masked?'1':'0')", '')
assert not re.search(r'(?:https?:|file:|//[a-z0-9]+\.|<script[^>]*src|fetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document\.cookie|@import)', checked, re.I)
assert not re.search(r'[\w.-]+@[\w.-]+\.\w+|/(?:home|workspace|users)/', source, re.I)
print('PASS Python data, covariance, 64 optimisations, offline build and reproducibility', flush=True)
script = source.split('<script>')[1].split('</script>')[0]
test = (HERE / 'test.js').read_text(encoding='utf8').replace('/* BUNDLE */', script)
subprocess.run(['node', '-'], input=test, text=True, check=True)
