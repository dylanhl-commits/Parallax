// Only a user click can start a session; all transcripts remain in memory.
;(() => {
  'use strict';
  const adapter=parallaxVoiceAdapter;
  function validated(name,raw){
    const def=adapter.definitions.find(x=>x.name===name);
    if(!def || typeof raw!=='string' || raw.length>2048)throw Error('Unknown tool or invalid arguments');
    const args=JSON.parse(raw), props=def.parameters.properties;
    if(!args || typeof args!=='object' || Array.isArray(args) ||
       Object.keys(args).length!==Object.keys(props).length ||
       Object.keys(props).some(k=>!Object.hasOwn(args,k)||!props[k].enum.includes(args[k])))
      throw Error('Invalid tool arguments');
    return adapter.execute(name,args);
  }
  function cost(u){
    const i=u.input_token_details,o=u.output_token_details;
    if(!i || !o || !Number.isFinite(i.text_tokens) || !Number.isFinite(o.text_tokens))return null;
    const c=i.cached_tokens_details||{}, cached=i.cached_tokens||0;
    // If modality breakdown is incomplete, treat cached tokens as uncached (upper estimate).
    const ct=c.text_tokens||0,ca=c.audio_tokens||0;
    const inputAudio=i.audio_tokens||0, outputAudio=o.audio_tokens||0;
    if(ct>i.text_tokens||ca>inputAudio||cached<ct+ca)return null;
    return ((i.text_tokens-ct)*4+ct*.4+(inputAudio-ca)*32+ca*.4+
      o.text_tokens*24+outputAudio*64)/1e6;
  }
  // Expose only pure test hooks in Node's isolated VM, never in a normal browser.
  if(typeof document==='undefined'){globalThis.voiceTest={validated,cost};return}
  const el=(tag,label)=>{const n=document.createElement(tag);if(label)n.textContent=label;return n};
  const {voice:content,track}=createPanel(adapter,options,{
    stop:()=>{if(active)disconnect()},
    clear:()=>{consent.checked=false;disconnect();transcript.replaceChildren()}
  });
  const status=el('p','Disconnected');status.setAttribute('role','status');
  const disclaimer=el('p',adapter.isPrivate?
    'Audio and selected aggregate portfolio ratios will be sent to OpenAI. No account records or balances are sent by tools. API charges apply.':
    'Audio and fictional model results are sent to OpenAI. API charges apply.');
  const consent=el('input');consent.type='checkbox';const label=el('label');label.append(consent,document.createTextNode(' I agree to send audio and tool results'));
  const controls=el('div');controls.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin:10px 0';
  const start=el('button','Connect microphone'),mute=el('button','Mute'),stop=el('button','Disconnect'),clear=el('button','Clear transcript');
  for(const b of [start,mute,stop,clear]){b.type='button';controls.append(b)}
  start.disabled=true;mute.disabled=stop.disabled=true;
  const usage=el('p','0 input / 0 output tokens · $0.0000 estimated');
  const transcript=el('div');transcript.setAttribute('role','log');transcript.setAttribute('aria-label','Session transcript');
  transcript.style.cssText='max-height:180px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere';
  const audio=el('audio');audio.autoplay=true;audio.playsInline=true;
  const replayAudio=el('button','Play assistant audio');
  replayAudio.hidden=true;
  replayAudio.onclick=()=>audio.play().then(()=>{replayAudio.hidden=true}).catch(()=>{status.textContent='Allow audio playback in your browser.'});
  start.className='primary';controls.className='controls';transcript.className='transcript';
  status.className='status';usage.className=disclaimer.className='muted';
  consent.disabled=!options.configured;
  content.append(disclaimer,label,controls,status,replayAudio,usage,transcript,audio);
  let active=null, totalInput=0,totalOutput=0,estimated=0,unknown=false;
  function updateConsent(){start.disabled=!options.configured||!!active||!consent.checked;mute.hidden=!active?.ready;stop.hidden=!active}
  consent.onchange=()=>{if(!consent.checked && active)disconnect('Consent withdrawn');updateConsent()};

  clear.onclick=()=>transcript.replaceChildren();
  function append(role,value){
    if(typeof value!=='string'||!value)return;
    const row=el('p',role+': '+value.slice(0,8000));transcript.append(row);
    while(transcript.children.length>100)transcript.firstChild.remove();
    transcript.scrollTop=transcript.scrollHeight;
  }
  function disconnect(msg='Disconnected'){
    const s=active;active=null;
    if(s){clearTimeout(s.timer);s.abort.abort();s.stream?.getTracks().forEach(t=>t.stop());s.dc?.close();s.pc?.close()}
    audio.srcObject=null;replayAudio.hidden=true;mute.disabled=stop.disabled=true;mute.textContent='Mute';
    status.textContent=msg;updateConsent();
  }
  function send(s,event){if(s===active&&s.dc?.readyState==='open')s.dc.send(JSON.stringify(event))}
  function onEvent(s,e){
    if(s!==active)return;
    if(e.type==='session.created'){
      send(s,{type:'session.update',session:{type:'realtime',tools:adapter.definitions,tool_choice:'auto'}});
    }else if(e.type==='session.updated'){
      if(s.ready)return;
      s.ready=true;clearTimeout(s.timer);
      s.timer=setTimeout(()=>{if(active===s)disconnect('10-minute session limit reached')},600000);
      updateConsent();status.textContent='Connected — listening';
      s.stream.getAudioTracks().forEach(t=>t.enabled=true);mute.disabled=false;
    }else if(e.type==='conversation.item.input_audio_transcription.completed'){
      append('You',e.transcript);
    }else if(e.type==='response.output_audio_transcript.done'){
      append('Assistant',e.transcript);
    }else if(e.type==='response.done'){
      const r=e.response||{};
      if(r.id&&s.responses.has(r.id))return;
      if(r.id)s.responses.add(r.id);
      const u=r.usage;
      if(u){
        totalInput+=u.input_tokens||0;totalOutput+=u.output_tokens||0;
        const value=cost(u);
        track('Realtime',value,(u.input_tokens||0)+' in / '+(u.output_tokens||0)+' out');
        if(value===null)unknown=true;else estimated+=value;
        usage.textContent=totalInput+' input / '+totalOutput+' output tokens · '+(unknown?'partial ':'')+'$'+estimated.toFixed(4)+' estimated (excludes transcription)';
      }
      const calls=(r.output||[]).filter(item=>item.type==='function_call'&&item.status==='completed'&&typeof item.call_id==='string'&&!s.calls.has(item.call_id));
      if(r.status==='failed'){disconnect('Voice response failed. Check API access and credits.');return}
      if(!s.ready||r.status!=='completed'||!calls.length)return;
      if(calls.length>10||s.toolTurns++>=20){disconnect('Tool-call limit reached');return}
      for(const call of calls){
        if(s.calls.has(call.call_id))continue;
        s.calls.add(call.call_id);
        let result;
        try{result=validated(call.name,call.arguments)}catch{result={error:'Tool unavailable: invalid arguments, privacy enabled, or calculation failed.'}}
        send(s,{type:'conversation.item.create',item:{type:'function_call_output',call_id:call.call_id,output:JSON.stringify(result)}});
      }
      send(s,{type:'response.create'});
    }else if(e.type==='error'){
      disconnect('Realtime error. Disconnect/reconnect after checking API access.');
    }
  }
  async function connect(){
    if(active||!consent.checked||!options.configured)return;
    if(!navigator.mediaDevices?.getUserMedia||typeof RTCPeerConnection==='undefined'){
      status.textContent='Use a browser supporting WebRTC and microphone access on localhost.';return
    }
    const s={abort:new AbortController(),responses:new Set(),calls:new Set(),toolTurns:0};
    active=s;updateConsent();stop.disabled=false;status.textContent='Requesting microphone…';
    s.timer=setTimeout(()=>{if(active===s)disconnect('Connection timed out.')},60000);
    try{
      s.stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      if(active!==s){s.stream.getTracks().forEach(t=>t.stop());return}
      s.stream.getAudioTracks().forEach(t=>{
        t.enabled=false;
        t.onended=()=>{if(active===s)disconnect('Microphone disconnected.')};
      });
      s.pc=new RTCPeerConnection();s.pc.ontrack=e=>{
        if(active!==s)return;
        audio.srcObject=e.streams[0]||new MediaStream([e.track]);
        audio.play().catch(()=>{if(active===s)replayAudio.hidden=false});
      };
      s.pc.onconnectionstatechange=()=>{if(active===s&&['failed','closed','disconnected'].includes(s.pc.connectionState))disconnect('Connection lost')};
      s.stream.getAudioTracks().forEach(t=>s.pc.addTrack(t,s.stream));
      s.dc=s.pc.createDataChannel('oai-events');
      s.dc.onmessage=e=>{if(active!==s)return;try{onEvent(s,JSON.parse(e.data))}catch{disconnect('Invalid realtime event')}};
      s.dc.onclose=s.dc.onerror=()=>{if(active===s)disconnect('Connection closed')};
      await s.pc.setLocalDescription(await s.pc.createOffer());
      if(active!==s)return;
      status.textContent='Connecting to OpenAI…';
      const reply=await fetch('/voice/session',{method:'POST',headers:{'Content-Type':'application/sdp','X-Parallax-Voice':window.parallaxVoiceToken},
        body:s.pc.localDescription.sdp,signal:s.abort.signal});
      if(!reply.ok)throw Error(await reply.text());
      const answer=await reply.text();if(active!==s)return;
      await s.pc.setRemoteDescription({type:'answer',sdp:answer});
    }catch(e){if(active===s)disconnect(e.name==='NotAllowedError'?'Microphone permission denied':String(e.message||'Connection failed').slice(0,160))}
  }
  start.onclick=connect;stop.onclick=()=>disconnect();
  mute.onclick=()=>{if(!active?.ready)return;const tracks=active.stream.getAudioTracks(),enable=!tracks[0].enabled;
    tracks.forEach(t=>t.enabled=enable);mute.textContent=enable?'Mute':'Unmute';status.textContent=enable?'Connected — listening':'Microphone muted'};
  updateConsent();
})();
