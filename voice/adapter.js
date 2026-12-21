// Read-only tools for the synthetic demo. Navigation is the only UI mutation.
const parallaxVoiceAdapter = (() => {
  const tool = (name, description, properties={}) => ({
    type:'function', name, description,
    parameters:{type:'object', properties, required:Object.keys(properties), additionalProperties:false}
  });
  const definitions=[
    tool('navigate','Open a dashboard tab',{page:{type:'string',enum:pages}}),
    tool('market_summary','Read the applied proxy return and quote freshness without starting updates'),
    tool('portfolio_risk','Current synthetic allocation and annualised risk and drift'),
    tool('forecast','Run the existing 5,000-path forecast using current inputs, without editing them'),
    tool('stress_test','Evaluate an existing fictional scenario without altering holdings',{scenario:{type:'string',enum:Object.keys(shocks)}})
  ];
  function execute(name,args) {
    if(name==='navigate' && pages.includes(args.page)){go(pages.indexOf(args.page));return {page:args.page}}
    if(masked) throw Error('Amounts are hidden. Reveal dashboard manually to permit analytics.');
    if(name==='market_summary') return typeof DemoMarkets==='undefined' ?
      {basis:'Fictional demo capital. No proxy valuation applied.'} : DemoMarkets.summary();
    if(name==='portfolio_risk'){
      const r=measures(state.w);
      return {basis:'fictional synthetic data',annualDrift:r.mu,annualVolatility:r.sigma,
        allocations:DATA.names.map((asset,i)=>({asset,weight:state.w[i],varianceShare:r.share[i]}))};
    }
    if(name==='forecast'){
      const r=simulate({...state,w:[...state.w]});
      return {basis:'fictional simulation; ratios to paid-in capital',model:state.model,years:state.horizon,
        paths:DATA.count,percentiles:r.end.map(x=>x/r.sumPaid),lossProbability:r.loss,expectedShortfallRatio:r.es/r.sumPaid};
    }
    if(name==='stress_test' && Object.hasOwn(shocks,args.scenario)){
      return {basis:'fictional one-off shock',scenario:args.scenario,portfolioReturn:shock(state.w,shocks[args.scenario]).total/DATA.capital};
    }
    throw Error('Unsupported tool or arguments');
  }
  return {definitions,execute,isPrivate:false};
})();
