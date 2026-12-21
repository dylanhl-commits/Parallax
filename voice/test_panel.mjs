// Exercise the complete panel in an isolated DOM with no network or credentials.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const nodes = [], calls = [], observers = [];
class Element {
  constructor(tag){
    this.tag=tag;this.children=[];this.dataset={};this.style={};this.value='';this.attrs={};nodes.push(this);
  }
  append(...items){
    this.children.push(...items);
    if(this.tag==='select' && !this.value)this.value=items[0].value;
  }
  attachShadow(){return new Element('root')}
  setAttribute(k,v){this.attrs[k]=v}
  getAttribute(k){return this.attrs[k]}
  removeAttribute(k){delete this.attrs[k]}
  replaceChildren(){this.children=[];this.textContent=''}
  addEventListener(){}
  focus(){}
}
const eye = new Element('eye');
const document={createElement:tag=>new Element(tag),createTextNode:text=>text,
  getElementById:()=>eye,body:new Element('body')};
const options={configured:true,css:'',extensions:['mp3'],maxAudio:25000000,maxQuestion:32000,maxPrompt:2000};
const parallaxVoiceAdapter={isPrivate:true, definitions:[],execute(name){
  if(name==='portfolio_risk')return {asOf:'2026-12-15', equityWeight:.6, bondWeight:.4};
  if(name==='forecast')return {model:'Heston',years:5,paths:5000,p05Ratio:.9,p95Ratio:2,medianRatio:1.4,
    lossProbability:.2,expectedShortfallRatio:.15};
}};
let streamTrack={},channel;
class Peer{
  createDataChannel(){return channel={sent:[],readyState:'open',close(){},send(s){this.sent.push(JSON.parse(s))}}}
  addTrack(){}
  createOffer(){return {type:'offer',sdp:'v=0 test'}}
  setLocalDescription(s){this.localDescription=s}
  setRemoteDescription(){}
  close(){}
}
const fakeMedia={getUserMedia:async()=>{streamTrack={stop(){this.stopped=true}};
  return {getAudioTracks:()=>[streamTrack],getTracks:()=>[streamTrack]}}};
let next;
const fetch=async(url,request)=>{
  calls.push({url,request});assert.equal(request.headers['X-Parallax-Voice'],'session');
  if(next)return next;
  return {ok:true,text:async()=>'v=0 answer',json:async()=>({
    model:'test',text:'<untrusted text>',image:'aGVsbG8=',usage:{input_tokens:25,output_tokens:50,seconds:60}
  })};
};
const listeners={};
const env={document,options,fetch,parallaxVoiceAdapter,window:{addEventListener(name,fn){listeners[name]=fn},confirm:()=>true,parallaxVoiceToken:'session'},
  MutationObserver:class{constructor(fn){observers.push(fn)}observe(){}},setTimeout,clearTimeout,AbortController,
  RTCPeerConnection:Peer,navigator:{mediaDevices:fakeMedia}};
const code=['translation.js','panel.js','client.js'].map(read).join('\n');
const find=predicate=>{const e=nodes.find(predicate);assert.ok(e);return e};
const btn=label=>find(n=>n.tag==='button'&&n.textContent===label);
const buttonClick=async label=>{const b=btn(label);assert.ok(!b.disabled);await b.onclick();await new Promise(r=>setImmediate(r))};
runInNewContext(code,env);
find(n=>n.className==='launch').onclick();
assert.equal(calls.length,0);
const question=find(n=>n.maxLength===32000), attachment=find(n=>n.children.includes(' Include these figures with my question')).children[0];
question.value='Explain risk';
await buttonClick('Ask Astra');
assert.equal(JSON.parse(calls[0].request.body).context,null);
const pick=find(n=>n.attrs['aria-label']==='Local calculation');
pick.value='forecast';pick.onchange();
attachment.checked=true;
listeners['parallax-valuation']();
assert.equal(attachment.checked,false);
assert.equal(question.value,'Explain risk');
assert.equal(calls.length,1);
attachment.checked=true;
await buttonClick('Ask Astra');
assert.equal(JSON.parse(calls[1].request.body).context.model,'Heston');
assert.ok(nodes.some(n=>n.textContent==='<untrusted text>'));
await buttonClick('Transcribe');
const file=find(n=>n.type==='file');
file.files=[{name:'example.txt',size:9}];await buttonClick('Send for transcription');
assert.equal(calls.length,2);
file.files=[{name:'example.mp3',size:999}];await buttonClick('Send for transcription');
assert.equal(calls[2].request.headers['X-Audio-Format'],'mp3');
await buttonClick('Review in Analyse');
assert.ok(question.value.includes('<untrusted text>'));assert.equal(attachment.checked,false);
assert.equal(calls.length,3);
await buttonClick('Image');
find(n=>n.maxLength===2000).value='A harbour';
await buttonClick('Generate with Sunburst');
assert.deepEqual(JSON.parse(calls[3].request.body),{prompt:'A harbour'});
assert.ok(find(n=>n.tag==='img').src.startsWith('data:image/png;'));
await buttonClick('Voice');
assert.ok(btn('Connect microphone').disabled);
const permission=find(n=>n.children.includes(' I agree to send audio and tool results')).children[0];
permission.checked=true;permission.onchange();
await buttonClick('Connect microphone');
assert.equal(streamTrack.enabled,false);
const event=data=>channel.onmessage({data:JSON.stringify(data)});
event({type:'session.created'});assert.equal(channel.sent[0].type,'session.update');
event({type:'session.updated'});assert.equal(streamTrack.enabled,true);
await buttonClick('Mute');event({type:'session.updated'});assert.equal(streamTrack.enabled,false);
await buttonClick('Translate');assert.ok(streamTrack.stopped);
await buttonClick('Analyse');
let release;next=new Promise(resolve=>{release=resolve});
await buttonClick('Ask Astra');
eye.setAttribute('aria-pressed','true');observers[0]();
release({ok:true,json:async()=>({text:'stale result'})});await new Promise(resolve=>setImmediate(resolve));
assert.ok(!nodes.some(n=>n.textContent==='stale result'));
assert.equal(question.value,'');assert.ok(find(n=>n.tag==='img').hidden);
assert.equal(attachment.checked,false);
const previous=calls.length;
nodes.length=0;options.configured=false;
runInNewContext(code,{...env});
find(n=>n.className==='launch').onclick();
for(const action of ['Ask Astra','Send for transcription','Start translation','Generate with Sunburst','Connect microphone']){
  assert.ok(btn(action).disabled);
}
assert.equal(calls.length,previous);
console.log('PASS all five panels, opt-in metrics, no-key mode, microphone controls, clearing and stale results');
