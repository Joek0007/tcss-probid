// r345 — Dawn 2026-12-04, airplane mode: "?" badge, nothing can be tapped. supabase-js (and every CDN library) was never
// cached: plain <script> = no-cors = opaque, and the worker only cached basic/cors responses. Offline → window.supabase
// undefined → initSupabase() false → no profile/permissions. Runs the REAL sw.js against a simulated network + cache.
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
const SUPA = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js';
function makeWorker(){
  const handlers = {}, store = {}, fetched = [], counters = { skip: 0 };
  let online = true;
  const cacheObj = { put(k, v){ store[typeof k === 'string' ? k : k.url] = v; return Promise.resolve(); }, add(){ return Promise.resolve(); },
    keys(){ return Promise.resolve(Object.keys(store).map(u => ({ url: u }))); }, delete(r){ delete store[r.url]; return Promise.resolve(true); } };
  const ctx = {
    self: { addEventListener(t, f){ handlers[t] = f; }, location: { origin: 'https://joek0007.github.io' }, clients: { claim(){ return Promise.resolve(); } }, skipWaiting(){ counters.skip++; return Promise.resolve(); } },
    caches: { open(){ return Promise.resolve(cacheObj); }, keys(){ return Promise.resolve(['tcss-runtime']); }, delete(){ return Promise.resolve(true); },
      match(k){ return Promise.resolve(store[typeof k === 'string' ? k : k.url]); } },
    fetch(r){ const u = typeof r === 'string' ? r : r.url; fetched.push({ u, mode: r && r.mode }); if (!online) return Promise.reject(new TypeError('offline'));
      return Promise.resolve({ ok: true, status: 200, type: (r && r.mode === 'cors') ? 'cors' : 'opaque', url: u, text(){ return Promise.resolve('<html></html>'); }, clone(){ return this; } }); },
    Request: function(u, o){ this.url = u; this.mode = (o && o.mode) || 'no-cors'; }, Response: { error(){ return { tag: 'error' }; } },
    URL, setTimeout, clearTimeout, console, Promise };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return { handlers, store, fetched, counters, setOnline(v){ online = v; },
    get(url, mode){ return new Promise(res => { let p = null; handlers.fetch({ request: { method: 'GET', url, mode: mode || 'no-cors', headers: { get(){ return '*/*'; } } }, respondWith(x){ p = x; }, waitUntil(){} }); res(p ? Promise.resolve(p) : null); }); } };
}
(async () => {
  console.log('── r345 CDN libraries cached for offline; APIs never cached ──');
  let w = makeWorker();
  let r = await w.get(SUPA, 'no-cors');
  ok('a <script> (no-cors) request for supabase-js is fetched by the worker in CORS mode', w.fetched.some(f => f.u === SUPA && f.mode === 'cors') && r && r.type === 'cors');
  await new Promise(x => setTimeout(x, 5));
  ok('…and saved, so it is available offline', !!w.store[SUPA]);
  w.setOnline(false);
  r = await w.get(SUPA, 'no-cors');
  ok('offline start: supabase-js served from the cache (no network)', r && r.url === SUPA);
  r = await w.get('https://api.mailgun.net/v3/domains/tcss.com/tracking', 'cors');
  ok('Mailgun / any non-library origin is NOT intercepted or cached', r === null && !w.store['https://api.mailgun.net/v3/domains/tcss.com/tracking']);
  // install precaches the boot libraries
  w = makeWorker();
  await new Promise(res => w.handlers.install({ waitUntil(p){ Promise.resolve(p).then(res, res); } }));
  // r346: r345 accidentally commented out skipWaiting — the new worker installed but never took over (stuck 'waiting').
  ok('install ENDS by calling skipWaiting (new version takes over; behavioural, not a text match)', w.counters.skip === 1);
  ok('install precaches supabase-js, Sortable, gridstack JS + CSS', [SUPA, 'https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.6/Sortable.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/gridstack.js/11.3.0/gridstack-all.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/gridstack.js/11.3.0/gridstack.min.css'].every(u => !!w.store[u]));
  { const w2 = makeWorker(); w2.setOnline(false); await new Promise(res => w2.handlers.install({ waitUntil(p){ Promise.resolve(p).then(res, res); } }));
    ok('install with no network still calls skipWaiting', w2.counters.skip === 1); }
  // activate purges a previously cached API reply but keeps libraries
  w.store['https://api.mailgun.net/v3/domains/tcss.com/tracking'] = { x: 1 };
  await new Promise(res => w.handlers.activate({ waitUntil(p){ Promise.resolve(p).then(res, res); } }));
  ok('activate removes a cached Mailgun reply, keeps the libraries', !w.store['https://api.mailgun.net/v3/domains/tcss.com/tracking'] && !!w.store[SUPA]);
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
