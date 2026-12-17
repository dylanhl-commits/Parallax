"""One-month fifth-percentile forecasts and integrated lower-tail means."""
import math

import numpy as np
from scipy.optimize import minimize
from scipy.signal import lfilter
from scipy.special import gammaln

from factors import MODELS, fit, generate
from variance import CAP, MIN_PCT_VARIANCE, ROOT2PI, estimate, simulate

DRAWS = 8_000
TAIL = 0.05
RETURN = 0.06
STUDENT = "Student GARCH"
HISTORY = "Historical"
VOL = ("GARCH", "EGARCH", STUDENT)
METHODS = (*MODELS, *VOL, HISTORY)
GROWTH = math.log1p(RETURN) / 12
# factors.fit expects a covariance matrix. A zero-weight, zero-return column
# keeps it two-dimensional and affects neither the fitted series nor its paths.
INDEX = np.array([1., 0.])


def lower_tail(values, probability=TAIL):
    """Linear sample quantile and integrated empirical lower-tail mean.

    With 24 observations, the 5% tail consists of the worst observation
    plus a 20% share of the second worst. All quantities use return signs.
    """
    values = np.asarray(values, dtype=float)
    if (values.ndim != 1 or not len(values) or not np.isfinite(values).all()
            or not 0 < probability <= 1):
        raise ValueError("A finite one-dimensional return sample and 0 < probability <= 1 are required")
    ordered = np.sort(values)
    mass = probability * len(ordered)
    k = int(mass)
    total = ordered[:k].sum()
    if k < len(ordered):
        total += (mass - k) * ordered[k]
    return float(np.quantile(ordered, probability)), float(total / mass)


def student_likelihood(params, squares, initial):
    """Negative log likelihood and next variance in daily percentage units.

    The density is t_nu scaled to unit variance. 'initial' is the variance
    before observation zero. Filtering squared returns yields h[1]..h[n].
    """
    theta, fraction, persistence, nu = params
    if not (theta > 0 and 0 <= fraction <= 1 and 0 <= persistence < 1 and nu > 2
            and initial > 0):
        raise ValueError("Nonstationary variance or invalid Student parameters")
    alpha, beta = persistence*fraction, persistence*(1-fraction)
    updated, _ = lfilter([1.], [1., -beta], theta*(1-persistence) + alpha*squares,
                          zi=[beta*initial])
    h = np.r_[initial, updated[:-1]]
    normaliser = .5*math.log(math.pi*(nu-2)) + gammaln(nu/2) - gammaln((nu+1)/2)
    nll = len(h)*normaliser + .5*(np.log(h) + (nu+1)*np.log1p(squares/((nu-2)*h))).sum()
    return float(nll), float(updated[-1])


def fit_student(x, annual):
    x = np.asarray(x, dtype=float)
    if x.ndim != 1 or len(x) < 60 or not np.isfinite(x).all() or x.std() < 1e-7:
        raise ValueError("Need at least 60 finite, nonconstant daily log returns in percent")
    squares = x*x
    initial = squares[:30].mean()
    bounds = [(.001, 100.), (0., 1.), (.001, .995), (2.1, 100.)]
    starts = [(squares.mean(), .08, .96, 7.), (initial, .22, .85, 15.)]
    fits = [minimize(lambda p: student_likelihood(p, squares, initial)[0], start,
                     method="L-BFGS-B", bounds=bounds,
                     options={"maxiter": 300, "ftol": 1e-11, "maxls": 40}) for start in starts]
    good = [f for f in fits if f.success and np.isfinite(f.fun)]
    if not good:
        raise ArithmeticError("No valid Student GARCH maximum-likelihood estimate")
    best = min(good, key=lambda r: r.fun)
    theta, f, persistence, nu = best.x
    _, h = student_likelihood(best.x, squares, initial)
    if not 0 < h < 1e10:
        raise ArithmeticError("Invalid Student variance")
    return dict(model=STUDENT, annual=annual, next_variance=h, nu=nu,
                omega=theta*(1-persistence), alpha=f*persistence, beta=(1-f)*persistence,
                gamma=0., at_bound=any(min(abs(a-v), abs(b-v)) < 1e-6
                                       for (a,b), v in zip(bounds, best.x)),
                converged_starts=len(good))


def advance(p, observed):
    """Update the variance state through previously observed returns, without refitting."""
    h = p["next_variance"]
    for x in observed:
        if p["model"] == "EGARCH":
            z = x / math.sqrt(h)
            h = math.exp(p["omega"] + p["beta"]*math.log(h)
                         + p["alpha"]*(abs(z)-ROOT2PI) + p["gamma"]*z)
        else:
            h = p["omega"] + p["alpha"]*x*x + p["beta"]*h
    if not 0 < h < 1e10:
        raise ArithmeticError("Invalid filtered variance")
    return dict(p, next_variance=h)


def student_tail(p, n, seed):
    """Simulate log returns and convert only the lower order statistics.

    An unbounded Student log shock has no finite exponential moment. The
    Gaussian location convention is a scenario input, never a mean target.
    """
    rng = np.random.default_rng(seed)
    h = np.full(n, p["next_variance"], dtype=float)
    limit = (100*CAP)**2 / p["annual"]
    nu = p["nu"]
    log_value = np.full(n, GROWTH)
    days = round(p["annual"]/12)
    hits = 0
    for _ in range(days):
        hits += np.count_nonzero(h > limit)
        np.clip(h, MIN_PCT_VARIANCE, limit, out=h)
        z = rng.standard_t(nu, n) * math.sqrt((nu-2)/nu)
        log_value += np.sqrt(h)*z*.01 - .00005*h
        h = p["omega"] + (p["alpha"]*z*z+p["beta"])*h
    # Linear quantile in simple-return units, identical to lower_tail().
    mass = n*TAIL
    k, count = int(mass), int(math.floor((n-1)*TAIL))
    left = np.expm1(np.sort(log_value)[:max(k+1, count+2)])
    q = left[count] + ((n-1)*TAIL-count)*(left[count+1]-left[count])
    es = (left[:k].sum() + (mass-k)*left[k]) / mass
    return (float(q), float(es)), hits/(n*days)


def forecast(model, training, trailing, annual, frozen, observed, seed, draws):
    """Fit only when frozen is None. 'observed' ends at the forecast origin."""
    p = frozen
    guard = {}
    if model == HISTORY:
        if p is None:
            p = dict(tail=lower_tail(trailing))
        tail = p["tail"]
    elif model in MODELS:
        if p is None:
            p = fit(np.column_stack((training, np.zeros_like(training))), INDEX, annual)
        y = next(generate(p, INDEX, model, draws, 1, seed))
        tail = lower_tail(y*math.exp(GROWTH)-1)
    else:
        if p is None:
            p = (fit_student(100*training, annual) if model == STUDENT
                 else estimate(100*training, model, annual))
        else:
            p = advance(p, 100*observed)
        if model == STUDENT:
            tail, guard["cap_rate"] = student_tail(p, draws, seed)
        else:
            y = next(simulate(p, draws, 1, seed, guard))
            tail = lower_tail(y*math.exp(GROWTH)-1)
    return tail, p, guard.get("cap_rate", 0.)
