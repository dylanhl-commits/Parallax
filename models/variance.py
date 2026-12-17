"""Gaussian GARCH and EGARCH filtering, estimation and simulation."""
import math

import numpy as np
from scipy.optimize import minimize


ROOT2PI = math.sqrt(2 / math.pi)
LOG2PI = math.log(2 * math.pi)
CAP = 2.0  # upper annualised conditional sigma in simulations
MIN_PCT_VARIANCE = 1e-10


def filter_garch(p, observations, initial):
    """Gaussian conditional NLL, analytic score, and next variance (percent squared).
    Parameters are long-run variance, alpha fraction and total persistence.
    """
    theta, f, persistence = map(float, p)
    h = initial
    loss = a = b = c = da = db = dc = 0.
    for e in observations:
        sq = e*e
        loss += math.log(h)+sq/h
        g = (1.-sq/h)/h
        a += g*da
        b += g*db
        c += g*dc
        partial = persistence*(1-f)
        da = 1.-persistence + partial*da
        db = persistence*(sq-h) + partial*db
        dc = f*sq+(1-f)*h-theta + partial*dc
        h = (1-persistence)*theta + persistence*(f*sq+(1-f)*h)
    return .5*(loss + len(observations)*LOG2PI), np.array([a,b,c])*.5, h


def filter_egarch(p, observations, initial):
    """Gaussian conditional NLL, analytic score, next variance.
    Parameters are long-run log variance, magnitude, asymmetry and persistence.
    """
    theta, alpha, gamma, beta = map(float, p)
    v = math.log(initial)
    loss = a = b = c = d = da = db = dc = dd = 0.
    for e in observations:
        if abs(v)>70:
            # Reject an unstable trial point in the numerical optimiser.
            return 1e25, np.zeros(4), math.nan
        z = e*math.exp(-.5*v)
        loss += v + z*z
        g = 1-z*z
        a += g*da
        b += g*db
        c += g*dc
        d += g*dd
        dv = beta-.5*(alpha*abs(z)+gamma*z)
        da = 1-beta + dv*da
        db = abs(z)-ROOT2PI + dv*db
        dc = z + dv*dc
        dd = v-theta + dv*dd
        v = (1-beta)*theta + beta*v + alpha*(abs(z)-ROOT2PI) + gamma*z
    return .5*(loss + len(observations)*LOG2PI), np.array([a,b,c,d])*.5, math.exp(v) if abs(v)<70 else math.nan


def estimate(x, model, annual):
    """Fit a zero-mean Gaussian conditional model with two deterministic starts."""
    x = np.asarray(x,dtype=float)
    if len(x)<60 or not np.isfinite(x).all() or np.std(x)<1e-7:
        raise ValueError("Need at least 60 finite, nonconstant daily returns.")
    y = x.tolist()
    h = float(np.mean(x[:30]**2))
    if h<=0: raise ValueError("Zero initial variance")
    if model=="GARCH":
        fun = filter_garch
        starts = [(float(np.mean(x*x)), .08, .96), (h, .22, .85)]
        bounds = [(.001,100.),(0.,1.),(.001,.995)]
    elif model=="EGARCH":
        fun = filter_egarch
        starts = [(math.log(np.mean(x*x)), .14,-.09,.96), (math.log(h), .26,0.,.82)]
        bounds = [(-7.,5.),(0.,1.5),(-.8,.8),(.001,.995)]
    else: raise ValueError(model)
    def objective(candidate):
        value, score, _ = fun(candidate, y, h)
        return value,score
    fitted = [minimize(objective,s,method="L-BFGS-B",jac=True,bounds=bounds,
                       options={"maxiter":300,"ftol":1e-12,"gtol":1e-7,"maxls":40})
              for s in starts]
    eligible = [r for r in fitted if r.success and np.isfinite(r.fun) and r.fun<1e20]
    if not eligible: raise ArithmeticError(f"No stable MLE for {model}")
    result = min(eligible,key=lambda r:r.fun)
    theta,*rest = result.x
    if model=="GARCH":
        f,persistence = rest
        alpha,beta,gamma = f*persistence,(1-f)*persistence,0.
    else:
        alpha,gamma,beta = rest
        persistence = beta
    omega = theta*(1-persistence)
    nll,_,v_next = fun(result.x,y,h)
    if not 0<v_next<1e10: raise ArithmeticError("Invalid forecast variance")
    k=len(result.x)
    return dict(model=model,omega=omega,alpha=alpha,beta=beta,gamma=gamma,
                persistence=persistence,loglik=-nll,aic=2*(k+nll),bic=math.log(len(x))*k+2*nll,
                n=len(x),annual=annual,next_vol=math.sqrt(v_next*annual)/100,
                next_variance=v_next,at_bound=bool(any(abs(fit-lo)<1e-6 or abs(fit-hi)<1e-6
                                  for fit,(lo,hi) in zip(result.x,bounds))),
                converged_starts=len(eligible),cap_rate=0.)


def simulate(p, n, months, seed, guard=None):
    """Yield monthly total-return factors with zero net expected drift.
    Conditional Gaussian -h/2 correction gives unit expected gross return.
    """
    rng=np.random.default_rng(seed)
    annual=p["annual"]
    limit=(100*CAP)**2/annual
    h=np.full(n,p["next_variance"],dtype=float)
    logvalue=np.zeros(n)
    omega,alpha,beta,gamma=[p[k] for k in ("omega","alpha","beta","gamma")]
    garch=p["model"]=="GARCH"
    hits=days=0
    for m in range(1,months+1):
        for _ in range(round(annual*m/12)-days):
            hits+=np.count_nonzero(h>limit)
            np.clip(h,MIN_PCT_VARIANCE,limit,out=h)
            z=rng.standard_normal(n)
            logvalue+=np.sqrt(h)*z*.01-.00005*h
            if garch:
                h=omega+(alpha*z*z+beta)*h
            else:
                h=np.exp(omega+beta*np.log(h)+alpha*(np.abs(z)-ROOT2PI)+gamma*z)
            days+=1
        if guard is not None:
            guard.update(cap_rate=hits/(n*days),days=days)
        yield np.exp(logvalue)
