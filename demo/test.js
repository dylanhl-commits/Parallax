// Lightweight DOM substitutes allow testing the bundled JavaScript in Node.
const assert=require('node:assert/strict'), nodes=new Map();
function node(id){
  const n={id,children:[],classList:{toggle(){}},setAttribute(k,v){this[k]=v},querySelectorAll(){return []},
    value:'',clientWidth:760,hidden:false,checked:false,style:{},offsetWidth:160,
    set innerHTML(str){
      this.content=str;
      this.children=[...str.matchAll(/<button\b/g)].map(()=>node(''));
      for (const [,name] of str.matchAll(/ id="([^"]+)"/g))nodes.set(name,node(name));
    },get innerHTML(){return this.content}};
  return n;
}
for(const id of ['heading','crumb','panel','menu','download','privacy','capital']) nodes.set(id,node(id));
const window={scrollTo(){},addEventListener(){}}, document={getElementById:id=>nodes.get(id)};
const localStorage=new Map([['parallax.demo.hideAmounts','1']]);
localStorage.getItem=localStorage.get;
localStorage.setItem=localStorage.set;
/* BUNDLE */
assert.equal($('privacy')['aria-pressed'],'true');
assert.equal($('download').disabled,true);
assert.ok(!$('metrics').innerHTML.includes('£'));
$('privacy').onclick();
assert.equal($('capital').innerHTML,'£100,000');
assert.equal(localStorage.get('parallax.demo.hideAmounts'),'0');
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' and '+b+' differ');
const w=DATA.weights, cash=[0,0,0,0,0,1], sum=a=>a.reduce((a,b)=>a+b,0);
near(sum(w),1);
near(sum(measures(w).share),1);
near(measures(cash).sigma,0);
near(replay(cash).series.at(-1),100000*Math.exp(.24));
near(shock(w,w.map(()=>-.4)).final,60000);
near(sum(changeWeight(cash,5,.75)),1);
near(sum(changeWeight(w,4,.1)),1);
for (const model of Object.keys(models)) {
  const opt={w,model,horizon:1,deposit:0,inflation:0};
  const out=simulate(opt);
  assert.equal(out.bands.length,13);
  near(out.mean,100000*Math.exp(measures(w).mu),1200);
  for(const band of out.bands)assert.ok(band.every((v,i)=>Number.isFinite(v)&&v>0&&(!i||v>=band[i-1])));
  assert.deepEqual(simulate(opt,120),simulate(opt,120));
  const bank=simulate({...opt,w:cash,deposit:500,inflation:.02},120);
  let exact=1e5,paid=1e5;
  for(let m=1;m<=12;m++){exact=exact*Math.exp(.024/12)+500;paid+=500/1.02**(m/12)}
  near(bank.sumPaid,paid);
  near(bank.end[2],exact/1.02);
}
console.log('PASS GBM, Merton, Heston, Bates, payments, deflation, replay and shocks');
assert.ok($('graph').innerHTML.includes('polygon'));
assert.ok(!$('graph').innerHTML.includes('NaN'));
$('horizon').children[0].onclick();assert.equal(exportRows.length,14);
$('edit').onclick();assert.equal(state.page,1);
$('target').value=0;$('target').oninput();$('apply').onclick();
assert.deepEqual(state.w,cash);
$('s5').oninput({target:{value:50}});near(state.w[5],.5);
$('reset').onclick();assert.deepEqual(state.w,w);
go(2);$('scenario').children[3].onclick();assert.equal(sum(state.changes),0);
$('s0').oninput({target:{value:-10}});near(exportRows[1][3],-3600);
go(3);assert.equal(exportRows.length,7);
go(0);$('graph').clientWidth=305;plot();assert.ok(!$('graph').innerHTML.includes('NaN'));
console.log('PASS navigation, charts and interaction smoke tests with a Node DOM stub');
$('deposit').onchange({target:{value:2719}});
const before=forecast;
$('privacy').onclick();
assert.equal(localStorage.get('parallax.demo.hideAmounts'),'1');
assert.equal(localStorage.size,1);
assert.equal(forecast,before);
assert.ok($('panel').innerHTML.includes('id="deposit" disabled'));
assert.ok(!$('panel').innerHTML.includes('2719'));
assert.equal($('download').disabled,true);
$('download').onclick(); // Would fail in this stub if an export was attempted.
const noAmounts=(...ids)=>ids.forEach(id=>assert.doesNotMatch($(id).innerHTML,/£[\d−]/));
function checkPlot(){
  $('graph').onkeydown({key:'ArrowLeft',preventDefault(){}});
  noAmounts('metrics','graph','tip','capital');
  assert.match($('tip').innerHTML,/Amount hidden/);
  assert.match($('metrics').innerHTML,/%/);
}
checkPlot();
$('horizon').children[1].onclick();checkPlot();
go(1);$('s1').oninput({target:{value:18}});checkPlot();noAmounts('contrib');
go(2);$('scenario').children[1].onclick();noAmounts('impact','metrics');
go(3);noAmounts('panel');
go(0);
localStorage.setItem=()=>{throw Error('Storage blocked')};
$('privacy').onclick();
assert.equal($('privacy')['aria-pressed'],'false');
assert.equal($('download').disabled,false);
assert.match($('panel').innerHTML,/value="2719"/);
assert.match($('metrics').innerHTML,/£[0-9]/);
assert.equal(state.horizon,3);
console.log('PASS saved privacy, all four views, chart tips, CSV guard and settings restoration');
