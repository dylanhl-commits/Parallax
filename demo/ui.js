const $=id=>document.getElementById(id);
// Hide values at render time, including copied text, chart labels and input values.
// Storage can be unavailable on a file URL. The switch still works in memory.
const privacyKey='parallax.demo.hideAmounts';
let masked=false;
try{masked=localStorage.getItem(privacyKey)==='1'}catch{}
const veil='<span class="veil" role="img" aria-label="Amount hidden">••••••</span>';
const num=(x,k=0)=>Math.abs(x).toLocaleString('en-GB',{maximumFractionDigits:k,minimumFractionDigits:k});
const gbp=x=>masked?veil:(x<-.5?'−':'')+'£'+num(x);
const pct=(x,k=1)=>(x<0?'−':'')+num(x*100,k)+'%';
const pages=['Forecast','Allocation','Stress tests','Method'];
const titles=['Wealth forecast','Asset allocation','Portfolio shocks','Model notes'];
const palette=['#ffba50','#dd8257','#9bd9f8','#659ab8','#c0afdb','#879aac'];
const models={GBM:'Geometric Brownian motion uses a constant volatility and continuous price changes.',
  Merton:'Merton adds infrequent jumps to the continuous model. Larger equity weights magnify the jumps.',
  Heston:'Heston varies volatility over time. Falling prices tend to coincide with rising volatility.',
  Bates:'Bates combines time-varying volatility with occasional jumps.'};
const shocks={'Downturn':[-.3,-.42,.08,-.09,.07,0],'Rate rise':[-.1,-.16,-.13,-.15,-.06,0],
  'Recovery':[.2,.32,-.04,.07,-.03,0],'Reset':[0,0,0,0,0,0]};
const state={page:0,w:[...DATA.weights],model:'GBM',horizon:5,deposit:0,inflation:0,paths:false,
  changes:[...shocks.Downturn],scenario:'Downturn',target:30};
let forecast,exportRows,plotData;
const dotLabel=i=>`<span><i class="dot" style="background:${palette[i]}"></i>${DATA.names[i]}</span>`;
const line=(name,val)=>`<div class="line"><span>${name}</span><b>${val}</b></div>`;
const strip=()=>`<div class="strip">${state.w.map((v,i)=>`<i style="flex:${v};background:${palette[i]}"></i>`).join('')}</div>`;
function stats(items){
  $('metrics').innerHTML=items.map(([l,v,f])=>`<div class="kpi"><div class="label">${l}</div><b>${v}</b><small>${f}</small></div>`).join('');
}
function group(id,values,selected,fn){
  $(id).innerHTML=values.map(v=>`<button class="${v===selected?'active':''}" aria-pressed="${v===selected}">${v}</button>`).join('');
  [...$(id).children].forEach((b,i)=>b.onclick=()=>{
    [...$(id).children].forEach(item=>{item.classList.toggle('active',item===b);item.setAttribute('aria-pressed',String(item===b))});
    fn(values[i]);
  });
}
const plotShell=()=>`<figure><svg class="plot" id="graph" role="img" tabindex="0" aria-label="Monthly wealth chart. Use arrow keys for values."></svg><div id="tip" hidden></div></figure>`;
function plot(){
  if(!$('graph')||!plotData)return;
  const {bands,paths,base}=plotData,svg=$('graph'),n=bands.length-1;
  const width=Math.max(275,svg.clientWidth||700),height=width<460?256:324,x0=54,x1=width-12,y0=14,y1=height-28;
  const vals=bands.flat().concat(paths.flat(),base);
  const high=Math.max(...vals),low=Math.min(...vals),unit=Math.pow(10,Math.floor(Math.log10((high-low||1)/5)));
  const step=[1,2,2.5,5,10].find(x=>x*unit>=(high-low)/5)*unit;
  const min=Math.max(0,Math.floor(low/step)*step),max=Math.ceil(high/step)*step;
  const X=i=>(x0+(x1-x0)*i/n),Y=v=>y1-(y1-y0)*(v-min)/(max-min||1);
  const points=arr=>arr.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1));
  const curve=(arr,color,extra='')=>`<polyline points="${points(arr).join(' ')}" fill="none" stroke="${color}" ${extra}/>`;
  const series=j=>bands.map(b=>b[j]);
  const area=(a,b,col)=>`<polygon fill="${col}" points="${points(series(a)).concat(points(series(b)).reverse()).join(' ')}"/>`;
  let html='';
  for(let v=min;v<=max+1e-5;v+=step){
    const label=v>=1000000?'£'+num(v/1e6,1)+'m':'£'+num(v/1e3,step<1000||v%1000?1:0)+'k';
    html+=`<path d="M${x0} ${Y(v)}H${x1}" stroke="#2a3645"/><text x="${x0-9}" y="${Y(v)+4}" text-anchor="end" ${masked?'class="veil" aria-hidden="true"':''}>${masked?'•••••':label}</text>`;
  }
  const ticks=n===12?3:n===36?12:n===60?12:24;
  for(let i=0;i<=n;i+=ticks){
    html+=`<text x="${X(i)}" y="${height-5}" text-anchor="${i===n?'end':i?'middle':'start'}">${i===0?'Start':i%12?i+'m':i/12+'y'}</text>`;
  }
  if(state.page===0)html+=area(0,4,'#19344a')+area(1,3,'#315d79')+curve(series(4),'#659ab8')+curve(series(0),'#659ab8');
  for(const path of paths)html+=curve(path,'#bfe4ff','opacity=".54" stroke-width=".9"');
  html+=curve(base,'#e0e6ed','stroke-dasharray="4 5"')+curve(series(2),'#ffba50','stroke-width="2.5"');
  html+=`<circle cx="${x1}" cy="${Y(series(2)[n])}" r="4" fill="#ffba50"/><path id="cursor" stroke="#ddeaf0" stroke-dasharray="2 3"/>`;
  svg.setAttribute('viewBox','0 0 '+width+' '+height);
  svg.innerHTML=html;
  const tip=$('tip');tip.hidden=true;
  let index=n;
  function show(i){
    index=Math.max(0,Math.min(n,i));
    const b=bands[index],x=X(index);
    $('cursor').setAttribute('d',`M${x} ${y0}V${y1}`);
    tip.innerHTML='Month '+index+'<br><span class="gold">'+(state.page===0?'Median ':'Value ')+gbp(b[2])+'</span>'+
      (state.page===0?'<br>95th &nbsp; '+gbp(b[4])+'<br>5th &nbsp;&nbsp; '+gbp(b[0])+'<br>Paid in '+gbp(base[index]):'');
    tip.hidden=false;tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,x>width*.6?x-10-tip.offsetWidth:x+10))+'px';
  }
  svg.onpointermove=e=>show(Math.round((e.clientX-svg.getBoundingClientRect().left-x0)*n/(x1-x0)));
  svg.onpointerdown=svg.onpointermove;
  svg.onpointerleave=svg.onblur=()=>{tip.hidden=true;$('cursor').removeAttribute('d')};
  svg.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1))}};
}
function renderForecast(previous){
  $('panel').innerHTML=`<div class="kpis" id="metrics"></div><div class="split"><div>
    <div class="toolbar"><h2>Projected value</h2><div class="group" id="horizon"></div></div>
    <div class="legend"><span><i class="median"></i>Median</span><span><i style="background:#315d79"></i>Middle 50%</span><span><i style="background:#19344a"></i>Middle 90%</span><span><i class="dash"></i>Paid in</span>
    <label><input id="paths" type="checkbox" ${state.paths?'checked':''}> Sample paths</label></div>
    ${plotShell()}<div class="row caption"><span>5,000 PATHS &nbsp; / &nbsp; MONTHLY</span><span id="basis"></span></div></div>
    <div class="controls"><h3>Simulation inputs</h3>
    <label class="field" style="display:block"><span class="label">MODEL</span><select id="model">${Object.keys(models).map(m=>`<option ${state.model===m?'selected':''}>${m}</option>`).join('')}</select></label>
    <p class="hint" id="desc"></p>
    <label class="field" style="display:block"><span class="label">MONTHLY ADDITION (£)</span><input class="number" id="deposit" ${masked?'disabled placeholder="••••••" title="Show amounts to edit"':`type="number" min="0" max="5000" step="1" value="${state.deposit}"`}></label>
    <div class="field"><label class="assetLabel" for="inflation">Annual inflation <output id="infl"></output></label><input id="inflation" type="range" min="0" max="8" step=".5" value="${state.inflation*100}"></div>
    <div id="summary"></div></div></div>
    <div class="secondary"><div class="toolbar"><h2>Portfolio mix</h2><button class="mini" id="edit">Edit weights →</button></div>
    ${strip()}<div class="exposure">${state.w.map((v,i)=>`<div class="assetLabel">${dotLabel(i)}<output>${pct(v)}</output></div>`).join('')}</div></div>`;
  group('horizon',['1Y','3Y','5Y','10Y'],state.horizon+'Y',v=>{state.horizon=parseInt(v);refresh()});
  $('model').onchange=e=>{state.model=e.target.value;refresh()};
  $('inflation').oninput=e=>$('infl').textContent=pct(+e.target.value/100);
  $('inflation').onchange=e=>{state.inflation=+e.target.value/100;refresh()};
  $('deposit').onchange=e=>{state.deposit=Math.max(0,Math.min(5000,Math.round(+e.target.value||0)));e.target.value=state.deposit;refresh()};
  $('deposit').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
  $('paths').onchange=e=>{state.paths=e.target.checked;plotData.paths=state.paths?forecast.samples:[];plot()};
  $('edit').onclick=()=>go(1);
  refresh(previous);
  function refresh(existing){
    forecast=existing??simulate(state);
    const {end,loss,lossBase,bands,samples,sumPaid}=forecast,{sigma,mu}=measures(state.w);
    $('basis').textContent=state.inflation?'TODAY’S GBP':'NOMINAL GBP';
    $('desc').textContent=models[state.model];$('infl').textContent=pct(state.inflation);
    $('summary').innerHTML=line('Annual drift',pct(mu,2))+line('Base volatility',pct(sigma,2));
    stats([['MEDIAN VALUE',gbp(end[2]),'End of year '+state.horizon],['LOWER TAIL',gbp(end[0]),'5th percentile'],['UPPER TAIL',gbp(end[4]),'95th percentile'],['LOSS CHANCE',pct(loss),'Below '+gbp(sumPaid)+' paid in']]);
    plotData={bands,paths:state.paths?samples:[],base:lossBase};plot();
    exportRows=[['model','inflation','monthly_deposit_GBP','month','paid_in_GBP','p05','p25','p50','p75','p95'],
      ...bands.map((row,i)=>[state.model,state.inflation,state.deposit,i,lossBase[i],...row])];
  }
}
function sliders(stress){
  return DATA.names.map((name,i)=>`<div class="slider"><label for="s${i}" class="assetLabel">${dotLabel(i)}<output id="v${i}"></output></label><input id="s${i}" type="range" min="${stress?-80:0}" max="${stress?80:100}" step="0.1"></div>`).join('');
}
function table(head,rows){
  return '<div class="scroller"><table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function allocation(){
  $('panel').innerHTML=`<div class="kpis" id="metrics"></div><div class="split"><div>
    <div class="toolbar"><h2>Synthetic replay</h2><button class="mini" id="reset">Reset mix</button></div>
    <div class="legend"><span><i class="median"></i>Portfolio</span><span><i class="dash"></i>Starting capital</span></div>
    ${plotShell()}<p class="hint">Ten fictional years with monthly rebalancing. No deposits or inflation adjustment.</p>
    <div class="secondary"><div class="assetLabel"><h3>Minimum variance mix</h3><output id="targetVal"></output></div>
    <input type="range" aria-label="Target drift" id="target" min="0" max="63" value="${state.target}">
    <div class="row"><small id="opt"></small><button class="mini" id="apply">Apply mix</button></div></div></div>
    <div class="controls"><h3>Portfolio weights</h3><p class="hint">Other holdings rescale as you move each slider.</p>${sliders(false)}<button class="action" id="run">Forecast this mix →</button></div></div>
    <div class="section"><h2>Risk contributions</h2><div id="contrib"></div><p class="hint">Variance shares can be negative when assets offset risk. With zero variance, all shares are undefined.</p></div>`;
  $('target').oninput=()=>{
    state.target=+$('target').value;
    const m=measures(DATA.frontier[state.target]);
    $('targetVal').textContent=pct(m.mu)+' drift';
    $('opt').textContent=pct(m.sigma,2)+' base volatility';
  };
  $('target').oninput();
  $('apply').onclick=()=>{state.w=[...DATA.frontier[state.target]];update()};
  $('run').onclick=()=>go(0);
  $('reset').onclick=()=>{state.w=[...DATA.weights];update()};
  state.w.forEach((v,i)=>$('s'+i).oninput=e=>{state.w=changeWeight(state.w,i,+e.target.value/100);update()});
  function update(){
    const {series,dd}=replay(state.w),{mu,sigma,share}=measures(state.w);
    stats([['REPLAY END',gbp(series.at(-1)),'Synthetic year 10'],['DRAWDOWN',pct(dd),'Worst peak to trough'],['DRIFT',pct(mu,2),'Annual assumption'],['BASE VOLATILITY',pct(sigma,2),'Annualised']]);
    plotData={bands:series.map(v=>[v,v,v]),base:series.map(()=>DATA.capital),paths:[]};plot();
    state.w.forEach((v,i)=>{$('s'+i).value=v*100;$('v'+i).textContent=pct(v)});
    $('contrib').innerHTML=table(['ASSET','WEIGHT','CAPITAL','VARIANCE SHARE'],state.w.map((v,i)=>[dotLabel(i),pct(v),gbp(v*DATA.capital),sigma>1e-8?pct(share[i]):'—']));
    exportRows=[['asset','weight','capital_GBP','variance_share'],...state.w.map((v,i)=>[DATA.names[i],v,v*DATA.capital,sigma>1e-8?share[i]:''])];
  }
  update();
}
function stress(){
  $('panel').innerHTML=`<div class="kpis" id="metrics"></div><div class="split"><div>
    <div class="toolbar"><h2>Instant impact</h2><div id="scenario" class="group"></div></div><div id="impact"></div>
    <p class="hint">All price changes apply once, simultaneously. The bars show each asset’s contribution to the change in portfolio value.</p></div>
    <div class="controls"><h3>Asset shocks</h3>${sliders(true)}<button class="action" id="mix">Adjust weights →</button></div></div>`;
  $('mix').onclick=()=>go(1);
  function presets(){group('scenario',Object.keys(shocks),state.scenario,k=>{state.scenario=k;state.changes=[...shocks[k]];update()})}
  state.changes.forEach((v,i)=>$('s'+i).oninput=e=>{state.changes[i]=+e.target.value/100;state.scenario='Custom';presets();update()});
  function update(){
    const {moves,total,final}=shock(state.w,state.changes),peak=Math.max(1,...moves.map(Math.abs));
    stats([['AFTER SHOCK',gbp(final),state.scenario==='Reset'?'Unchanged':state.scenario],['NET CHANGE',gbp(total),pct(total/DATA.capital,2)+' of capital'],['LOSSES',gbp(moves.reduce((s,x)=>s+Math.min(x,0),0)),'Before offsets'],['GAINS',gbp(moves.reduce((s,x)=>s+Math.max(x,0),0)),'Positive moves']]);
    state.changes.forEach((v,i)=>{$('s'+i).value=v*100;$('v'+i).textContent=pct(v)});
    $('impact').innerHTML=table(['ASSET','WEIGHT','IMPACT','CHANGE'],moves.map((v,i)=>{
      const p=v/peak*50;
      return [dotLabel(i),pct(state.w[i]),`<div class="axis"><i style="left:${50+Math.min(p,0)}%;width:${Math.abs(p)}%;background:${v<0?'var(--red)':'var(--blue)'}"></i></div>`,`<span class="${v<0?'red':'blue'}">${gbp(v)}</span>`];
    }));
    $('impact').querySelectorAll('tr td:nth-child(3)').forEach(cell=>cell.className='bar');
    exportRows=[['asset','weight','shock','change_GBP'],...moves.map((v,i)=>[DATA.names[i],state.w[i],state.changes[i],v])];
  }
  presets();update();
}
function method(){
  $('panel').innerHTML=`<div class="section"><h2>Illustrative annual inputs</h2>
    <p>Python generates 120 monthly returns using three fictional common factors and independent noise. The annual covariance matrix comes from this sample. Annual arithmetic drifts are fixed assumptions. Cash has zero volatility.</p>
    ${table(['ASSET','DRIFT','VOLATILITY','CURRENT MIX'],state.w.map((w,i)=>[dotLabel(i),pct(DATA.drift[i]),pct(Math.sqrt(DATA.cov[i][i]),2),pct(w)]))}</div>
    <div class="section"><h2>How the forecast works</h2>
    <p>Each run starts with ${gbp(DATA.capital)} and uses the same random seed across 5,000 paths. The portfolio maintains constant weights. Its base variance is wᵀΣw and its drift is the weighted average of asset drifts.</p>
    <p>GBM uses Gaussian log increments with a variance correction. Heston multiplies the base variance by a mean-reverting process with initial and long-run levels of 1, speed 4, volatility coefficient 1.6 and price correlation −0.55. Full truncation Euler uses 48 steps per year.</p>
    <p>Merton and Bates add compensated Poisson jumps averaging 0.35 per year. Log jump sizes are normal with mean −0.13 and standard deviation 0.08, both multiplied by total equity weight. Bates also uses Heston volatility.</p>
    <p>Contributions arrive at month end. Inflation discounts each balance and contribution to initial purchasing power. Loss chance counts paths below cumulative paid-in capital at the horizon. Each band summarises one month at a time. Paths can leave and re-enter it.</p></div>
    <div class="section"><h2>Interpretation</h2><p>The optimiser searches long-only portfolios for minimum base variance at each target drift. Stress tests use independent manual inputs. The numbers are fictional illustrations of model behaviour. They exclude transaction costs, tax and fees and carry no investment recommendation.</p></div>`;
  exportRows=[['asset','drift','volatility','current_weight'],...state.w.map((w,i)=>[DATA.names[i],DATA.drift[i],Math.sqrt(DATA.cov[i][i]),w])];
}
const views=[renderForecast,allocation,stress,method];
function go(page){
  state.page=page;
  $('heading').textContent=titles[page];
  $('crumb').textContent='0'+(page+1)+' / '+pages[page].toUpperCase();
  $('menu').innerHTML=pages.map((p,i)=>`<button class="${page===i?'active':''}" ${page===i?'aria-current="page"':''}><span>0${i+1}</span>${p}</button>`).join('');
  [...$('menu').children].forEach((button,i)=>button.onclick=()=>go(i));
  views[page]();window.scrollTo(0,0);
}
function privacyControls(){
  $('privacy').setAttribute('aria-pressed',String(masked));
  $('privacy').title=masked?'Show amounts':'Hide amounts';
  $('capital').innerHTML=gbp(DATA.capital);
  $('download').disabled=masked;
  $('download').title=masked?'Show amounts to export':'Export CSV';
}
$('privacy').onclick=()=>{
  masked=!masked;
  try{localStorage.setItem(privacyKey,masked?'1':'0')}catch{}
  privacyControls();
  // Keep the current view, settings and paths. No new simulation on an eye click.
  views[state.page](forecast);
};
$('download').onclick=()=>{
  if(masked)return;
  const csv=exportRows.map(row=>row.join(',')).join('\r\n');
  const link=document.createElement('a'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  link.href=url;link.download='Parallax-Demo-'+pages[state.page].replace(' ','-')+'.csv';
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
window.addEventListener('resize',plot);
privacyControls();
go(0);
