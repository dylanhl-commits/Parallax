// Execute the same dashboard bundle used on localhost with fake time and quotes.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';

const read = file => readFileSync(new URL(file, import.meta.url),'utf8');
const source = read('./Parallax-Demo.html').split('<script>')[1].split('</script>')[0];
const stub = read('./test.js').split('/* BUNDLE */')[0];
const clock = {now:Date.parse('2026-12-21T15:00:00Z')/1000};
const env = {require:()=>assert, clock, AbortController, Event, setTimeout, clearTimeout};
const app = runInNewContext(stub+`
const events = {}, badge = {}, foot = {textContent:'Demo'};
let fetches = 0, interval = null, getQuote;
const listen = (name,fn)=>{events[name]=fn};
window.addEventListener = document.addEventListener = listen;
window.dispatchEvent = e => events[e.type]?.(e);
document.querySelector = selector=>selector==='.stamp'?badge:foot;
document.createElement = node;
nodes.get('panel').before = ()=>{};
function setInterval(fn){assert.equal(interval,null); interval=fn;return 1}
function clearInterval(){interval=null}
Date.now=()=>clock.now*1000;
async function fetch(path,options){
  fetches++;
  assert.equal(path,'api/quotes');
  assert.equal(options.headers['X-Parallax'],'demo-proxies');
  return {ok:true,json:getQuote}
}
`+source+'\n'+read('markets.js')+'\n'+read('../voice/adapter.js')+`
({
   $, state, DATA, document, events, go, proxy:DemoMarkets, adapter:parallaxVoiceAdapter,
   set:fn=>getQuote=fn, tick:()=>interval(), calls:()=>fetches, rows:()=>exportRows,
   toggle:()=>$('proxyToggle').onclick(), idle:()=>interval===null,
   forecast:()=>forecast, gbp
})
`,env);

function batch(price=110,fx=1.25) {
  const quotes = Object.fromEntries(['VT','VB','GOVT','LQD','GLD'].map(s=>
    [s,{currency:'USD',price,previous:100,time:clock.now}]));
  quotes['GBPUSD=X']={currency:'USD',price:fx,previous:1.25,time:clock.now};
  return {quotes,checked:clock.now,wait:300};
}
const {state,DATA,$,adapter,proxy} = app;
const check=(v,expected)=>assert.ok(Math.abs(v-expected)<1e-6,v+' vs '+expected);
const advance=async(n=300)=>{clock.now+=n;await app.tick()};
assert.equal(app.calls(),0);
assert.equal(app.idle(),true);
assert.equal(DATA.capital,100000);
$('privacy').onclick(); // The existing stub starts masked.
state.model='Bates';state.horizon=1;state.deposit=123;state.inflation=.03;
state.paths=true;
const mix = [...state.w];
app.set(()=>batch());
await app.toggle();
check(DATA.capital,109400);
assert.equal(app.calls(),1);
assert.equal(state.model,'Bates');
assert.equal(state.deposit,123);
assert.equal(state.paths,true);
assert.equal(state.inflation,.03);
assert.deepEqual([...state.w],mix);
check(app.forecast().lossBase[0],109400);
check(app.rows()[1][4],109400);
check(adapter.execute('market_summary',{}).proxyReturnGBP,.094);
check(adapter.execute('forecast',{}).lossProbability,app.forecast().loss);
await advance(299);assert.equal(app.calls(),1);
await advance(1);check(DATA.capital,109400); // same prices, no compounding
app.go(2);
$('s0').oninput({target:{value:-10}});
app.set(()=>batch(120,1.5)); // local price gain cancelled by FX
await advance();
check(DATA.capital,100000);
check(app.rows()[1][3],-3600);
assert.equal(state.scenario,'Custom');
app.go(1);
$('s5').oninput({target:{value:50}});
app.set(()=>batch());
await advance();
check(DATA.capital,105000);
check(app.rows().slice(1).reduce((s,r)=>s+r[2],0),105000);
$('reset').onclick();
app.events.click({target:$('reset')});
assert.equal($('capital').innerHTML,app.gbp(109400));
app.go(3);
app.document.hidden=true;
await advance();
assert.equal(app.calls(),4);
app.document.hidden=false;
app.set(()=>batch(95));
await app.events.visibilitychange();
check(DATA.capital,95300);
assert.match($('panel').innerHTML,/95,300/);
$('privacy').onclick();
assert.throws(()=>adapter.execute('market_summary',{}));
app.set(()=>batch(103));
await advance();
assert.doesNotMatch($('capital').innerHTML,/£\d/);
assert.equal($('download').disabled,true);
const prior = DATA.capital;
for (const invalid of [
  b=>delete b.quotes.VT,
  b=>b.quotes.VT.time-=86400,
  b=>b.quotes.GLD.previous=null,
  b=>b.quotes.VB.currency='EUR',
  b=>b.quotes['GBPUSD=X'].time-=97*3600,
  b=>b.checked+=600,
  b=>b.quotes.VB.price=NaN,
  b=>b.quotes.GLD={error:'rate_limited'}
]) {
  app.set(()=>{const b=batch();invalid(b);return b});
  await advance();
  check(DATA.capital,prior);
  assert.equal(proxy.summary().previousReport,true);
}
app.set(()=>{throw Error()});
await advance(97*3600);
check(DATA.capital,100000);
let resolve;
app.set(()=>new Promise(r=>resolve=r));
clock.now+=300;
const late=app.tick();
await Promise.resolve();
const count = app.calls();
await app.tick();
assert.equal(app.calls(),count);
await app.toggle();
resolve(batch());
await late;
assert.equal(app.idle(),true);
assert.equal(DATA.capital,100000);
app.set(()=>batch());
await app.toggle();
check(DATA.capital,109400);
app.events.pagehide();
assert.equal(app.idle(),true);
assert.equal(DATA.capital,100000);
console.log('PASS proxy revaluation, forecast, allocation, stress, export, privacy, invalid data and cancellation');
