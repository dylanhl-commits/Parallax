// Simulate microphone access, WebRTC and stale events without credentials or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const nodes = [], calls = [], durations = [], states = [], peers = [];
function createElement(tag) {
  const element = { tag, append() {}, setAttribute() {}, play: async () => {} };
  nodes.push(element);
  return element;
}
const find = tag => nodes.find(n => n.tag === tag);
const button = label => nodes.find(n => n.textContent === label);
function microphone() {
  const track = { stop(){ this.stopped = true; } };
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
}
class Peer {
  constructor() { peers.push(this); }
  addTrack(track) { this.track = track; }
  createDataChannel() { return this.channel = {close() {}}; }
  createOffer() { return {type:'offer', sdp:'v=0 source'}; }
  setLocalDescription(offer) { this.localDescription = offer; }
  setRemoteDescription(answer) { this.remoteDescription = answer; }
  close() { this.closed = true; }
}
const mediaDevices = {getUserMedia: async () => microphone()};
const source = readFileSync(new URL('translation.js', import.meta.url), 'utf8');
const mount = runInNewContext(source + '\nmountTranslation', {
  document:{createElement}, window:{addEventListener() {}}, navigator:{mediaDevices},
  RTCPeerConnection:Peer, AbortController, setTimeout, clearTimeout,
  fetch:async (url, config) => {
    calls.push({url,config});
    return {ok:true,text:async () => 'v=0 answer'};
  }
});
const controls = mount(createElement('div'), {
  configured:true, token:'token', begin:()=>{}, active:x=>states.push(x), usage:x=>durations.push(x)
});
const start = button('Start translation'), consent = find('input');
const captions = nodes.find(n => n.className === 'transcript');
find('select').value = 'fr';
await start.onclick();
assert.equal(states.length, 0);
consent.checked = true;
consent.onchange();
await start.onclick();
const peer = peers[0];
assert.equal(calls[0].url, '/voice/translate?language=fr');
assert.equal(calls[0].config.headers['X-Parallax-Voice'],'token');
assert.equal(peer.remoteDescription.sdp, 'v=0 answer');
assert.equal(peer.track.enabled, false);
peer.channel.onopen();
assert.equal(peer.track.enabled, true);
const delta = text => peer.channel.onmessage({data:JSON.stringify({type:'session.output_transcript.delta',delta:text})});
delta('Bon'); delta('jour');
assert.equal(captions.textContent,'Bonjour');
button('Mute microphone').onclick();
assert.equal(peer.track.enabled, false);
button('Unmute microphone').onclick();
assert.equal(peer.track.enabled, true);
consent.checked = false;
consent.onchange();
delta('stale');
assert.equal(captions.textContent, '');
assert.ok(peer.track.stopped && peer.closed);
assert.equal(durations.length, 1);
assert.deepEqual(states,[true,false]);

let release;
mediaDevices.getUserMedia = () => new Promise(resolve => { release = resolve; });
consent.checked = true;
consent.onchange();
const pending = start.onclick();
controls.stop();
const late = microphone();
release(late);
await pending;
assert.equal(late.track.stopped, true);
assert.equal(calls.length, 1);
assert.equal(controls.isActive(), false);
console.log('PASS translation consent, captions, session controls and cancellation');
