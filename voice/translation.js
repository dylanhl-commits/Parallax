// Dedicated interpreter session. Only microphone audio enters this WebRTC connection.
function mountTranslation(host, api) {
  'use strict';
  const languages = {en:'English', fr:'French', de:'German', es:'Spanish', it:'Italian', pt:'Portuguese', ja:'Japanese'};
  function node(tag, text = '', cls = '') {
    const element = document.createElement(tag);
    element.textContent = text;
    element.className = cls;
    if (tag === 'button') element.type = 'button';
    return element;
  }
  const choice = node('select');
  for (const [code, name] of Object.entries(languages)) {
    const option = node('option', name);
    option.value = code;
    choice.append(option);
  }
  const target = node('label', 'Translate into ');
  target.append(choice);
  const consent = node('input');
  consent.type = 'checkbox';
  const permission = node('label');
  permission.append(consent, ' Send microphone audio to OpenAI for live translation. API charges apply.');
  const start = node('button', 'Start translation', 'primary');
  const mute = node('button', 'Mute microphone');
  const stop = node('button', 'Disconnect');
  const play = node('button', 'Play translated audio');
  const clear = node('button', 'Clear captions');
  const status = node('p', '', 'status');
  status.setAttribute('role', 'status');
  const captions = node('div', '', 'transcript');
  captions.setAttribute('role', 'log');
  captions.setAttribute('aria-label', 'Translated speech');
  const audio = node('audio');
  audio.autoplay = true;
  audio.playsInline = true;
  const controls = node('div', '', 'controls');
  controls.append(start, mute, stop, play);
  host.append(target, node('p', 'Speak in another language. Use headphones to avoid echo.', 'muted'),
    permission, controls, status, captions, clear, audio);

  let current = null;
  const available = api.configured && !!navigator.mediaDevices?.getUserMedia && typeof RTCPeerConnection === 'function';
  const initial = !api.configured ? 'Set OPENAI_API_KEY and restart the launcher.' :
    available ? 'Microphone off' : 'This browser needs microphone and WebRTC support.';
  function refresh() {
    choice.disabled = !!current;
    consent.disabled = !available;
    start.disabled = !available || !!current || !consent.checked;
    mute.hidden = !current?.started;
    mute.textContent = current?.track?.enabled ? 'Mute microphone' : 'Unmute microphone';
    stop.hidden = !current;
    play.hidden = !current?.blocked;
    clear.hidden = !captions.textContent;
  }
  function disconnect(message = initial) {
    const session = current;
    current = null;
    if (session) {
      clearTimeout(session.timer);
      session.abort.abort();
      session.stream?.getTracks().forEach(track => track.stop());
      session.channel?.close();
      session.peer?.close();
      audio.srcObject = null;
      if (session.started) api.usage((Date.now() - session.started) / 1000);
      api.active(false);
    }
    status.textContent = message;
    refresh();
  }
  function reset() {
    consent.checked = false;
    captions.textContent = '';
    disconnect();
  }
  async function playAudio(session) {
    if (!session || !audio.srcObject) return;
    try { await audio.play(); session.blocked = false; }
    catch { session.blocked = true; }
    if (current === session) refresh();
  }
  async function connect() {
    if (!available || current || !consent.checked || !Object.hasOwn(languages, choice.value)) return;
    const language = choice.value;
    api.begin();
    const session = {abort: new AbortController()};
    current = session;
    api.active(true);
    captions.textContent = '';
    captions.lang = language;
    status.textContent = 'Waiting for microphone permission…';
    refresh();
    const fail = message => { if (current === session) disconnect(message); };
    session.timer = setTimeout(() => fail('Connection timed out. Try again.'), 60000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true}, video: false});
      if (current !== session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      session.stream = stream;
      const track = session.track = stream.getAudioTracks()[0];
      track.enabled = false;
      track.onended = () => fail('Microphone disconnected.');
      status.textContent = 'Connecting to the interpreter…';
      const peer = session.peer = new RTCPeerConnection();
      peer.addTrack(track, stream);
      peer.onconnectionstatechange = () => {
        if (['disconnected','failed','closed'].includes(peer.connectionState)) fail('Translation connection lost.');
      };
      peer.ontrack = event => {
        if (current !== session) return;
        audio.srcObject = event.streams[0] || new MediaStream([event.track]);
        playAudio(session);
      };
      const channel = session.channel = peer.createDataChannel('oai-events');
      channel.onopen = () => {
        if (current !== session) return;
        clearTimeout(session.timer);
        session.started = Date.now();
        session.timer = setTimeout(() => fail('Translation ended after 10 minutes.'), 600000);
        track.enabled = true;
        status.textContent = 'Listening · ' + languages[language] + ' output';
        refresh();
      };
      channel.onclose = channel.onerror = () => fail('Translation connection closed.');
      channel.onmessage = event => {
        if (current !== session) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return fail('Invalid translation event.'); }
        if (['error','session.error','session.closed'].includes(data?.type)) return fail('Translation session ended.');
        if (data?.type !== 'session.output_transcript.delta' || typeof data.delta !== 'string') return;
        captions.textContent = (captions.textContent + data.delta).slice(-24000);
        captions.scrollTop = captions.scrollHeight;
        clear.hidden = !captions.textContent;
      };
      await peer.setLocalDescription(await peer.createOffer());
      if (current !== session) return;
      const response = await fetch('/voice/translate?language=' + language, {
        method: 'POST', headers: {'Content-Type':'application/sdp', 'X-Parallax-Voice': api.token},
        body: peer.localDescription.sdp, signal: session.abort.signal
      });
      if (!response.ok) return fail(response.status === 429 ?
        'Please wait before reconnecting.' : 'Translation unavailable. Check API access and credits.');
      const sdp = await response.text();
      if (current === session) await peer.setRemoteDescription({type:'answer', sdp});
    } catch (error) {
      fail(error.name === 'NotAllowedError' ? 'Microphone permission denied.' : 'Unable to start translation.');
    }
  }
  consent.onchange = () => consent.checked ? refresh() : reset();
  clear.onclick = () => { captions.textContent = ''; refresh(); };
  start.onclick = connect;
  play.onclick = () => playAudio(current);
  stop.onclick = () => disconnect();
  mute.onclick = () => {
    if (!current?.started) return;
    const track = current.track;
    track.enabled = !track.enabled;
    status.textContent = track.enabled ? 'Listening · ' + languages[choice.value] + ' output' :
      'Microphone muted. Disconnect to stop usage.';
    refresh();
  };
  window.addEventListener('pagehide', reset);
  disconnect();
  return {stop: () => disconnect(), clear: reset, isActive: () => !!current};
}
