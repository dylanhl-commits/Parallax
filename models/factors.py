"""Diffusion, jump and stochastic variance models for one monthly projection."""
import numpy as np

MODELS = ("GBM", "Merton", "Heston", "Bates")
STEPS = 4
# Fixed scenario parameters, distinct from an option-implied calibration.
KAPPA, XI, RHO = 4.0, 2.0, -0.55


def fit(x, w, annual):
    """Split the covariance into portfolio and independent residual factors."""
    cov=np.cov(x,rowvar=False)*annual
    vol=np.sqrt(w@cov@w)
    b=cov@w/vol
    residual=cov-np.outer(b,b)
    eig,vec=np.linalg.eigh(residual)
    root=vec*np.sqrt(np.maximum(eig,0))
    r=x@w
    flags=np.abs(r-r.mean())>3*r.std(ddof=1)
    tail=r[flags]
    lam=len(tail)*annual/len(x)
    mean=tail.mean() if len(tail) else 0.
    sd=tail.std(ddof=0) if len(tail) else 0.
    # Reserve a portion of the systematic log variance for market-wide jumps.
    share=lam*(mean**2+sd**2)/vol**2
    shrink=np.sqrt(.4/share) if share>.4 else 1.
    return dict(cov=cov,b=b,root=root,vol=vol,lam=lam,jmu=mean*shrink,jsd=sd*shrink,
                share=min(share,.4),flags=flags,annual=annual)


def generate(params, w, model, n, months, seed, steps=STEPS):
    """Yield simulated buy-and-hold index multiples at zero drift each month.
    Add any common annual expected return g by multiplying by (1+g)**t.
    """
    if model not in MODELS:
        raise ValueError(model)
    jumps=model in ('Merton','Bates')
    stochastic=model in ('Heston','Bates')
    rng,noise,vrng,jrng=[np.random.default_rng(s) for s in np.random.SeedSequence(seed).spawn(4)]
    sys=params['b']
    loading=sys/params['vol']
    q=params['share'] if jumps else 0.
    beta=sys*np.sqrt(1-q)
    lam=params['lam'] if jumps else 0.
    a,d=params['jmu'],params['jsd']
    compensation=lam*np.expm1(loading*a+.5*(loading*d)**2)
    var=np.diag(params['cov'])-sys**2*q
    dt=1/(12*steps)
    variance=np.ones(n)
    logvalue=np.zeros((n,len(w)))
    for _ in range(months):
        integrated=np.zeros(n)
        systematic=np.zeros(n)
        for j in range(steps):
            v=np.maximum(variance,0)*dt
            z=rng.standard_normal(n)
            integrated+=v
            systematic+=np.sqrt(v)*z
            if stochastic:
                z_v=RHO*z+np.sqrt(1-RHO**2)*vrng.standard_normal(n)
                variance+=KAPPA*(dt-v)+XI*np.sqrt(v)*z_v
        # Conditional on the factor path the independent residual diffusion
        # is Gaussian with covariance integrated * residual covariance.
        eps=noise.standard_normal(logvalue.shape)@params['root'].T
        logvalue+=np.sqrt(integrated[:,None])*eps+systematic[:,None]*beta
        logvalue-=.5*integrated[:,None]*var
        if lam:
            count=jrng.poisson(lam/12,n)
            shock=a*count+d*np.sqrt(count)*jrng.standard_normal(n)
            logvalue+=shock[:,None]*loading-compensation/12
        yield np.exp(logvalue)@w
