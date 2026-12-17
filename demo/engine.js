// The engine takes synthetic arrays from build.py. No storage or network access.
function stream(seed) {
  let s = seed >>> 0, spare;
  function uniform() {
    s = (s + 0x6D2B79F5) >>> 0;
    let x = s;
    x = Math.imul(x ^ x >>> 15, x | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  }
  function normal() {
    if (spare !== undefined) {const r=spare; spare=undefined; return r}
    const a = Math.sqrt(-2 * Math.log(1-uniform())), b = 2 * Math.PI * uniform();
    spare = a * Math.sin(b);
    return a * Math.cos(b);
  }
  function poisson(lambda) {
    let count = 0, product = uniform();
    while(product > Math.exp(-lambda)) {product *= uniform(); count++}
    return count;
  }
  return {uniform, normal, poisson};
}
const dot = (a,b)=>a.reduce((acc,x,i)=>acc+x*b[i],0);
function measures(w) {
  const marginal = DATA.cov.map(row=>dot(row,w)), variance=dot(w,marginal);
  return {mu:dot(DATA.drift,w), sigma:Math.sqrt(Math.max(0,variance)),
    share:w.map((a,i)=>variance>1e-16?a*marginal[i]/variance:0)};
}
function changeWeight(w, i, value) {
  const rest=1-w[i], t=Math.max(0,Math.min(1,value));
  return w.map((x,k)=>k===i?t:rest<1e-12?(1-t)/(w.length-1):x*(1-t)/rest);
}
function simulate({w, model, horizon, deposit, inflation}, n=DATA.count) {
  const {mu,sigma}=measures(w), extra=model==='Merton'||model==='Bates',
    stochastic=model==='Heston'||model==='Bates', seed=DATA.seed,
    price=stream(seed), vol=stream(seed+100), rare=stream(seed+200);
  const dt=1/48, rho=-0.55, kappa=4, xi=1.6;
  const lambda=extra?.35:0;
  const jumpMean=-.13*(w[0]+w[1]), jumpSd=.08*(w[0]+w[1]);
  const compensator=lambda*Math.expm1(jumpMean+.5*jumpSd**2);
  const wealth=new Float64Array(n).fill(DATA.capital), fac=new Float64Array(n).fill(1);
  const samples=Array.from({length:6},()=>[DATA.capital]);
  const bands=[Array(5).fill(DATA.capital)], lossBase=[DATA.capital];
  let sumPaid=DATA.capital, deflator=1, sorted;
  for(let m=1;m<=12*horizon;m++) {
    deflator=(1+inflation)**(m/12);
    sumPaid+=deposit/deflator;
    lossBase.push(sumPaid);
    for(let i=0;i<n;i++){
      let r=(mu-compensator)/12;
      for(let j=0;j<4;j++){
        const v=Math.max(fac[i],0), z=price.normal(), s=Math.sqrt(v*dt);
        r+=sigma*s*z-.5*sigma*sigma*s*s;
        if(stochastic) fac[i]+=kappa*(1-v)*dt+xi*s*(rho*z+Math.sqrt(1-rho*rho)*vol.normal());
      }
      if(extra) {
        const count=rare.poisson(lambda/12);
        if(count) r+=count*jumpMean+Math.sqrt(count)*jumpSd*rare.normal();
      }
      wealth[i]=wealth[i]*Math.exp(r)+deposit;
    }
    samples.forEach((line,i)=>line.push(wealth[i]/deflator));
    sorted=wealth.slice().sort();
    bands.push([.05,.25,.5,.75,.95].map(p=>{
      const index=p*(n-1), low=Math.floor(index);
      return (sorted[low]+(index-low)*(sorted[low+1]-sorted[low]))/deflator;
    }));
  }
  const bottom=Math.max(1,Math.round(n*.05)), end=bands.at(-1);
  const es=sumPaid-sorted.slice(0,bottom).reduce((a,b)=>a+b,0)/bottom/deflator;
  const loss=sorted.reduce((a,x)=>a+(x/deflator<sumPaid-1e-7),0)/n;
  return {bands, samples, lossBase, sumPaid, loss, es, end, mean:sorted.reduce((a,b)=>a+b,0)/n/deflator};
}
function replay(w) {
  const series=[DATA.capital];
  let peak=DATA.capital, dd=0;
  DATA.logs.forEach(row=>{
    const next=series.at(-1)*dot(w,row.map(Math.exp));
    peak=Math.max(peak,next); dd=Math.min(dd,next/peak-1);
    series.push(next);
  });
  return {series,dd};
}
function shock(w, changes) {
  const moves=changes.map((r,i)=>DATA.capital*r*w[i]), total=moves.reduce((a,b)=>a+b,0);
  return {moves, total, final:DATA.capital+total};
}
