// Injected only by the loopback launcher. The portable demo stays offline.
const DemoMarkets = (() => {
  const proxies = ['VT', 'VB', 'GOVT', 'LQD', 'GLD', 'GBPUSD=X'];
  const clock = () => Math.floor(Date.now()/1000);
  const london = new Intl.DateTimeFormat('en-GB', {
    timeZone:'Europe/London', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'
  });
  const tradingDay = new Intl.DateTimeFormat('en-GB', {timeZone:'America/New_York'});
  const stamp = seconds => london.format(seconds*1000);
  const base = DATA.capital;
  let active = false, pending = null, last = null, due = 0, timer, error = '';

  // A single validated batch prices the whole fictional mix. A missing ETF
  // or FX rate must never silently become a flat return or a partial mark.
  function read(batch, now) {
    if (!Number.isSafeInteger(batch?.checked) || batch.checked > now+120 || now-batch.checked > 600)
      throw Error('Missing or old refresh timestamp.');
    const quotes = proxies.map(symbol => batch.quotes?.[symbol]);
    if (quotes.some(q => q?.error === 'rate_limited')) throw Error('Provider rate limit. Waiting to retry.');
    if (quotes.some(q => q?.currency !== 'USD' || !Number.isSafeInteger(q.time) ||
      q.time > batch.checked+120 || now-q.time > 96*3600 ||
      ![q.price,q.previous].every(v => Number.isFinite(v) && v>0 && v<1e15)))
      throw Error('Missing, invalid or expired quotes.');
    const fx = quotes.pop();
    if (new Set(quotes.map(q => tradingDay.format(q.time*1000))).size !== 1)
      throw Error('Waiting for all five funds to report the same trading day.');
    // Each sterling return uses the fund and FX feed's respective prior close.
    const moves = quotes.map(q => (q.price/q.previous)*(fx.previous/fx.price)-1);
    if (moves.some(v => !Number.isFinite(v) || v <= -1 || v > 100))
      throw Error('Invalid proxy move.');
    moves.push(0); // Sterling cash
    const times = [...quotes,fx].map(q => q.time);
    return {moves, times, checked:batch.checked, oldest:Math.min(...times)};
  }

  // Read from the fixed starting amount on every access. The allocation
  // sliders can change the hypothetical mix without compounding old marks.
  Object.defineProperty(DATA, 'capital', {
    enumerable:true, get:()=>last ? base*(1+dot(state.w,last.moves)) : base
  });

  const strip = document.createElement('section');
  strip.className = 'controls';
  strip.style.cssText = 'margin-top:18px;padding:12px 16px';
  strip.setAttribute('aria-label','Market updates');
  strip.innerHTML = '<div class="toolbar" style="margin-bottom:4px">'+
    '<h3>Market proxies <span class="blue" id="proxyMove"></span></h3>'+
    '<button id="proxyToggle" class="mini" type="button" aria-pressed="false">Start market updates</button></div>'+
    '<div id="proxyState" role="status"></div><div id="proxyTape" class="legend" hidden></div>'+
    '<small>Yahoo Finance · every 5 min while visible · quotes may be delayed. '+
    'Proxy returns versus previous closes adjust fictional starting capital. Model assumptions stay fixed.</small>';
  $('panel').before(strip);
  const badge = document.querySelector('.stamp');
  const foot = document.querySelector('footer');
  const originalFooter = foot.textContent;

  function label(v) {return (v>0?'+':'')+pct(v,2)}
  function summary() {
    if (!last) return {basis:'Fictional demo capital. No proxy valuation applied.'};
    return {
      basis:'Fictional mix revalued from USD proxies in GBP versus respective prior closes. Fixed model assumptions.',
      checked:new Date(last.checked*1000).toISOString(), oldestQuote:new Date(last.oldest*1000).toISOString(),
      previousReport:!!error || clock()-last.checked>600, delayed:clock()-last.oldest>1800,
      proxyReturnGBP:dot(state.w,last.moves)
    };
  }
  function status() {
    const now = clock();
    $('proxyToggle').setAttribute('aria-pressed',String(active));
    $('proxyToggle').textContent = active ? 'Stop and reset' : 'Start market updates';
    $('proxyMove').textContent = last ? ' · '+label(dot(state.w,last.moves))+' in GBP' : '';
    badge.textContent = last ? 'GBP / PROXY' : 'GBP / DEMO';
    foot.textContent = last ? 'DEMONSTRATION / Fictional holdings and assumptions with indicative market proxies. Scenarios exclude fees and tax.' : originalFooter;
    $('proxyTape').hidden = !last;
    $('proxyTape').innerHTML = last ? last.moves.map((r,i) =>
      '<span title="'+DATA.names[i]+'">'+(i===5?'GBP cash':proxies[i])+' <b class="'+(r<0?'red':'blue')+'">'+label(r)+'</b></span>').join('') : '';
    const info = [];
    if (pending) info.push('Checking quotes…');
    if (error) info.push(error);
    if (!last) info.push('Using the original demo capital.');
    else {
      if (error || now-last.checked>600) info.push('Using the last complete valuation.');
      info.push('Checked '+stamp(last.checked)+' · oldest quote '+stamp(last.oldest)+' London time.');
      if (now-last.oldest>1800) info.push('Delayed by over 30 min or market closed.');
    }
    $('proxyState').textContent = info.join(' ');
    $('proxyState').className = error?'red':'';
  }

  function apply(next) {
    const previous = DATA.capital;
    last = next;
    if (previous !== DATA.capital) {
      // Keep the current tab, model, target, edits, custom stress scenario
      // and privacy mode. Never trigger the eye button or its session reset.
      const focused = document.activeElement;
      const editing = focused?.id && $('panel').contains(focused);
      const pendingValue = editing && focused.id==='deposit' ? focused.value : null;
      $('capital').innerHTML = gbp(DATA.capital);
      views[state.page]();
      if (editing) {
        const replacement = $(focused.id);
        if (pendingValue!==null && !masked && replacement) replacement.value = pendingValue;
        replacement?.focus({preventScroll:true});
      }
    }
    window.dispatchEvent(new Event('parallax-valuation'));
  }

  async function refresh() {
    if (!active || pending || document.hidden || clock()<due) return;
    const task = new AbortController();
    pending = task;
    status();
    const timeout = setTimeout(()=>task.abort(),35000);
    let next;
    due = clock()+300;
    try {
      const response = await fetch('api/quotes',{cache:'no-store',credentials:'omit',
        mode:'same-origin',redirect:'error',headers:{'X-Parallax':'demo-proxies'},signal:task.signal});
      if (!response.ok) throw Error();
      const batch = await response.json();
      if (pending!==task) return;
      const now = clock();
      due = now+(Number.isFinite(batch?.wait)?Math.max(1,Math.ceil(batch.wait)):300);
      try {
        next = read(batch,now);
        if (last && (next.checked<last.checked || next.times.some((v,i)=>v<last.times[i]))) {
          next = null;
          error = 'Older quote batch rejected.';
        } else error = '';
      } catch (e) {error = e.message}
    } catch {
      if (pending===task) error = 'Could not reach the quote service.';
    } finally {
      clearTimeout(timeout);
      if (pending===task) {
        pending = null;
        if (next) apply(next);
        status();
      }
    }
  }

  function tick() {
    if (!active || document.hidden) return;
    if (last && clock()-last.oldest>96*3600) {
      error = 'The previous valuation expired.';
      apply(null);
    }
    status();
    return refresh();
  }
  function stop() {
    active = false;
    clearInterval(timer);
    const task = pending;
    pending = null;
    task?.abort();
    due = 0;
    error = '';
    if (last) apply(null);
    status();
  }
  $('proxyToggle').onclick = () => {
    if (active) return stop();
    active = true;
    timer = setInterval(tick,15000);
    return tick();
  };
  // Allocation events bubble after the dashboard has recalculated its mix.
  function reweight(e) {
    if (!last || state.page!==1 || !/^(s[0-5]|apply|reset)$/.test(e.target.id)) return;
    $('capital').innerHTML=gbp(DATA.capital);
    status();
    if (e.type!=='input') window.dispatchEvent(new Event('parallax-valuation'));
  }
  document.addEventListener('input',reweight);
  document.addEventListener('click',reweight);
  document.addEventListener('change',reweight);
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('pagehide',stop);
  status();
  return {summary};
})();
