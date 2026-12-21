// The preview reads explicit aggregate fields from the existing dashboard tools.
// A request can only attach the exact snapshot the user has reviewed.
function previewMetrics(adapter, kind) {
  const risk = adapter.execute('portfolio_risk', {});
  const snapshot = adapter.isPrivate ? {source:'snapshot',asOf:risk.asOf} : {source:'synthetic'};
  if (kind === 'risk') {
    if (adapter.isPrivate) return {...snapshot, ...risk};
    return {...snapshot, annualDrift:risk.annualDrift, annualVolatility:risk.annualVolatility};
  }
  const data = adapter.execute('forecast', {});
  const {model, years, paths, lossProbability, expectedShortfallRatio} = data;
  return {...snapshot, model, years, paths, lossProbability, expectedShortfallRatio,
    p05Ratio:data.p05Ratio ?? data.percentiles[0], medianRatio:data.medianRatio ?? data.percentiles[2],
    p95Ratio:data.p95Ratio ?? data.percentiles[4]};
}

function createPanel(adapter, config, voice) {
  const host = document.createElement('div');
  host.id = 'parallax-assistant';
  const root = host.attachShadow({mode:'open'});
  document.body.append(host);
  const node = (tag, text='', cls='') => {
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const button = (text, fn, cls) => {
    const b = node('button',text,cls);
    b.onclick = fn;
    return b;
  };
  const bars = () => {
    const n = node('span','','mark');
    n.setAttribute('aria-hidden','true');
    for(let i=0;i<5;i++) n.append(node('i'));
    return n;
  };
  const status = () => {
    const p = node('p','','status');
    p.setAttribute('role','status');
    return p;
  };
  const launch = button('',open,'launch');
  launch.append(bars(),'Assistant');
  launch.setAttribute('aria-expanded','false');
  const panel = node('section','','panel');
  panel.hidden = true;
  panel.setAttribute('aria-label','Parallax assistant');
  const head = node('div','','head'), close = button('×',hide,'close');
  close.setAttribute('aria-label','Close assistant and disconnect microphone');
  head.append(bars(),node('strong','Parallax assistant'),close);
  const menu = node('div','','switch'), body = node('div','','body');
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','Assistant tools');
  const foot = node('div','','foot'), meter = node('span');
  const reset = button('Clear session',clear);
  foot.append(meter,reset);
  root.append(node('style',config.css),launch,panel);
  panel.append(head, menu, body, foot);
  if(!config.configured)body.append(node('p','Local preview only. Restart with --ask-key to enable OpenAI tools.','notice'));

  const panes = {}, tabs = {};
  let selected = 'Analyse', pending = null, snapshot = null;
  let estimate = 0, partial = false, count = 0;
  const usage = node('details'), breakdown = node('div');
  usage.append(node('summary','Usage this page'),breakdown);
  const records = new Map();
  function track(name, price, details='') {
    if(name) {
      count++;
      if(Number.isFinite(price))estimate += price;
      else partial = true;
      const data = records.get(name) || {total:0, n:0, missing:false};
      data.n++;
      if(Number.isFinite(price)) data.total+=price;
      else data.missing = true;
      data.last = details;
      records.set(name,data);
    }
    meter.textContent = count ? (partial?'Partial estimate ':'Estimated ')+'$'+estimate.toFixed(4) : 'No API usage recorded';
    breakdown.replaceChildren();
    for(const [label,row] of records){
      breakdown.append(node('p',label+' × '+row.n+' · $'+row.total.toFixed(4)+(row.missing?' (partial)':'')+
        (row.last?' · Latest '+row.last:'')));
    }
    breakdown.append(node('p','USD estimates from reported usage. Voice input transcription, cancelled work and billing adjustments may differ. Clearing the session keeps the usage totals.'));
  }
  track();
  for(const name of ['Analyse','Voice','Transcribe','Translate','Image']){
    tabs[name] = button(name,()=>select(name));
    menu.append(tabs[name]);
    panes[name] = node('div');
    body.append(panes[name]);
  }
  body.append(usage);
  const interpreter = mountTranslation(panes.Translate,{
    configured:config.configured, token:window.parallaxVoiceToken,
    begin:()=>voice.stop(), active:flag=>{host.dataset.translating=String(flag)},
    usage:seconds=>track('Translation',seconds*0.034/60,Math.round(seconds)+' s')
  });
  function stopAudio(){
    voice.stop();
    interpreter.stop();
  }
  function select(name) {
    if(selected !== name)stopAudio();
    selected = name;
    for(const [key,div] of Object.entries(panes)){
      div.hidden = key!==name;
      tabs[key].setAttribute('aria-pressed',String(key===name));
    }
    if(!panel.hidden && name==='Analyse' && !snapshot)refresh();
    body.scrollTop=0;
  }
  function hide(){
    stopAudio();
    panel.hidden=true;
    launch.hidden=false;
    launch.setAttribute('aria-expanded','false');
    launch.focus();
  }
  function open(){
    panel.hidden=false;
    launch.hidden=true;
    launch.setAttribute('aria-expanded','true');
    select(selected);
    tabs[selected].focus();
  }
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();hide()}});
  const hidden = ()=>document.getElementById('privacy')?.getAttribute('aria-pressed')==='true';
  const labels = {source:'Data',asOf:'As of',annualDrift:'Annual drift',annualVolatility:'Base volatility',
    equityWeight:'Equity weight',bondWeight:'Bond weight',equityAnnualVolatility:'Equity volatility',
    portfolioAnnualVolatility:'Portfolio volatility',model:'Model',years:'Years',paths:'Paths',
    lossProbability:'Probability of loss',expectedShortfallRatio:'Expected shortfall / paid in',
    p05Ratio:'5th percentile / paid in',medianRatio:'Median / paid in',p95Ratio:'95th percentile / paid in'};
  const preview = node('div','','preview'), pick = node('select');
  pick.setAttribute('aria-label','Local calculation');
  for(const [value,title] of [['risk','Portfolio risk'],['forecast','Current forecast']]){
    const option=node('option',title);option.value=value;pick.append(option);
  }
  const row = node('div','','controls'), metrics=node('dl'), previewMessage=node('p','','muted');
  const attach = node('input');attach.type='checkbox';
  const share = node('label');
  share.append(attach,' Include these figures with my question');
  function refresh(){
    snapshot = null;
    attach.checked=false;
    attach.disabled=true;
    metrics.replaceChildren();
    previewMessage.textContent='';
    if(hidden()){
      previewMessage.textContent='Privacy mode is on. Portfolio figures are unavailable.';
      return;
    }
    try{
      const result = previewMetrics(adapter,pick.value);
      for(const [key,value] of Object.entries(result)){
        if(!Object.hasOwn(labels,key) || (typeof value==='number' && !Number.isFinite(value)))throw Error();
        const formatted = typeof value==='number' && !['years','paths'].includes(key) ?
          (100*value).toFixed(2)+'%' : String(value);
        metrics.append(node('dt',labels[key]),node('dd',formatted));
      }
      snapshot=result;
      attach.disabled=!config.configured;
      previewMessage.textContent='Calculated locally. Refresh after changing dashboard inputs.';
    }catch{
      metrics.replaceChildren();
      previewMessage.textContent='Unable to read the current dashboard settings.';
    }
  }
  pick.onchange=refresh;
  row.append(pick,button('Refresh figures',refresh));
  preview.append(row,metrics,previewMessage,share);
  const question=node('textarea'), questionLabel=node('label','Question or source text');
  question.placeholder='What does my downside risk estimate mean?';
  question.maxLength=config.maxQuestion;
  questionLabel.append(question);
  const answer=node('div','','transcript'), analysisStatus=status();
  const analyse=button('Ask Astra',()=>{
    if(!question.value.trim()){analysisStatus.textContent='Enter your question first.';return}
    if(attach.checked && (hidden() || !snapshot)){refresh();return}
    const data={question:question.value, context:attach.checked ? snapshot : null};
    request('analyse',data,analysisStatus,result=>{answer.textContent=result.text});
  },'primary');
  panes.Analyse.append(preview,questionLabel,node('p','Send your text to OpenAI for a one-off analysis. No live market feed or web search. API charges apply.','muted'),
    analyse,analysisStatus,answer);

  const recording=node('input'), fileLabel=node('label','Recorded call or interview');
  recording.type='file';
  recording.accept=config.extensions.map(x=>'.'+x).join(',');
  fileLabel.append(recording);
  const transcript=node('div','','transcript'), audioStatus=status();
  const use=button('Review in Analyse',()=>{
    if(question.value.trim() && !window.confirm('Replace the current question with the transcript?'))return;
    const prompt='Summarise the key financial claims and flag uncertainties in this transcript.\n\n';
    question.value=prompt+transcript.textContent.slice(0,config.maxQuestion-prompt.length);
    select('Analyse');
    attach.checked=false;
    analysisStatus.textContent=transcript.textContent.length+prompt.length>config.maxQuestion?
      'The recording is long. Only the first part fits here. Review it before sending.':'Review the text before sending it to Astra.';
    question.focus();
  });
  use.hidden=true;
  const transcribe=button('Send for transcription',()=>{
    const file=recording.files?.[0], ext=file?.name.split('.').at(-1).toLowerCase();
    if(!file||!file.size||file.size>config.maxAudio||!config.extensions.includes(ext)){
      audioStatus.textContent='Select a supported recording up to 25 MB.';return;
    }
    request('transcribe',file,audioStatus,result=>{
      transcript.textContent=result.text;use.hidden=false;
    },ext);
  },'primary');
  panes.Transcribe.append(fileLabel,node('p','Send one recording you have permission to share to OpenAI. Up to 25 MB. API charges apply.','muted'),
    transcribe,audioStatus,transcript,use);

  const prompt=node('textarea'), promptLabel=node('label','Illustration brief');
  prompt.maxLength=config.maxPrompt;
  prompt.placeholder='A financial research report cover showing shipping routes across European ports';
  promptLabel.append(prompt);
  const image=node('img'), save=node('a','Download PNG','link'), imageStatus=status();
  image.hidden=save.hidden=true;
  save.download='Parallax-illustration.png';
  const generate=button('Generate with Sunburst',()=>{
    if(!prompt.value.trim()){imageStatus.textContent='Describe the illustration first.';return}
    const text=prompt.value;
    request('illustrate',{prompt:text},imageStatus,result=>{
      image.alt=text;
      image.src=save.href='data:image/png;base64,'+result.image;
      image.hidden=save.hidden=false;
    });
  },'primary');
  panes.Image.append(promptLabel,node('p','Send this brief to OpenAI for one conceptual illustration. No dashboard figures are attached. API charges apply.','muted'),
    generate,imageStatus,image,save);

  const actions=[analyse,transcribe,generate];
  function enable(){
    for(const action of actions)action.disabled=!config.configured || !!pending;
    for(const input of [recording,prompt,question])input.disabled=!!pending;
    use.disabled=!!pending;
  }
  function account(result,task){
    const {input_tokens:i, output_tokens:o, seconds}=result.usage||{};
    if(task==='transcribe'){
      track('Transcription',seconds*0.0045/60,Number.isFinite(seconds)?seconds+' s':'');
    }else{
      const price=task==='analyse' ? (8*i+40*o)/1e6 : (5*i+30*o)/1e6;
      track(task==='analyse'?'Astra':'Sunburst',price,Number.isFinite(i)&&Number.isFinite(o)?i+' in / '+o+' out':'');
    }
  }
  async function request(task,data,message,done,extension){
    if(pending || !config.configured)return;
    const current=pending=new AbortController();
    enable();
    message.textContent='Waiting for OpenAI…';
    const headers={'X-Parallax-Voice':window.parallaxVoiceToken,
      'Content-Type':extension?'application/octet-stream':'application/json'};
    if(extension)headers['X-Audio-Format']=extension;
    try{
      const res=await fetch('/ai/'+task,{method:'POST',headers,body:extension?data:JSON.stringify(data),signal:current.signal});
      if(!res.ok){
        const error=await res.text();
        if(pending===current)message.textContent=error.slice(0,180);
        return;
      }
      const result=await res.json();
      if(pending!==current)return;
      done(result);
      account(result,task);
      message.textContent='Completed · '+result.model;
    }catch{
      if(pending===current)message.textContent='Request failed. Check the local launcher.';
    }finally{
      if(pending===current){pending=null;enable()}
    }
  }
  function clear(){
    pending?.abort();
    pending=null;
    voice.clear();
    interpreter.clear();
    for(const area of [metrics,transcript,answer,analysisStatus,audioStatus,imageStatus])area.replaceChildren();
    question.value=prompt.value=recording.value='';
    attach.checked=false;
    attach.disabled=true;
    snapshot=null;
    image.removeAttribute('src');
    image.alt='';
    save.removeAttribute('href');
    image.hidden=save.hidden=use.hidden=true;
    previewMessage.textContent='Refresh to preview current figures locally.';
    enable();
  }
  const eye=document.getElementById('privacy');
  if(eye)new MutationObserver(clear).observe(eye,{attributes:true,attributeFilter:['aria-pressed']});
  window.addEventListener('parallax-valuation',()=>{
    // Reconfirm consent before sharing any figures changed by a market update.
    attach.checked=false;
    attach.disabled=true;
    snapshot=null;
    if(!panel.hidden && selected==='Analyse')refresh();
  });
  window.addEventListener('pagehide',clear);
  enable();
  select(selected);
  return {voice:panes.Voice,track};
}
