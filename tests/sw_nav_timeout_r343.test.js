// r343 — Dawn 2026-12-04: one bar of LTE → white screen (airplane mode worked). The page request hung with no time
// limit. Loads the REAL sw.js with a simulated network: hang / fail / fast / no cached shell.
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../sw.js', 'utf8').replace('var NAV_TIMEOUT_MS = 4000;', 'var NAV_TIMEOUT_MS = 60;');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }

function makeWorker(netMode, hasCache){
  const handlers = {}, put = [];
  const CACHED = { tag: 'cached-shell' }, FRESH = { tag: 'fresh', status: 200, clone(){ return this; } };
  const ctx = {
    self: { addEventListener(t, f){ handlers[t] = f; }, clients: { claim(){ return Promise.resolve(); } }, skipWaiting(){} },
    caches: {
      match(k){ return Promise.resolve(hasCache && (k === './index.html' || (k && k.url)) ? CACHED : undefined); },
      open(){ return Promise.resolve({ put(k, v){ put.push(v); }, add(){ return Promise.resolve(); }, addAll(){ return Promise.resolve(); } }); },
      keys(){ return Promise.resolve([]); }, delete(){ return Promise.resolve(true); } },
    fetch(){ if (netMode === 'hang') return new Promise(() => {}); if (netMode === 'fail') return Promise.reject(new Error('offline'));
             if (netMode === 'slowfresh') return new Promise(r => setTimeout(() => r(FRESH), 150)); return Promise.resolve(FRESH); },
    Request: function(u){ this.url = u; }, Response: { error(){ return { tag: 'error' }; } },
    URL, setTimeout, clearTimeout, console, Promise };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return { go(){ return new Promise(res => {
      let p, waited = null;
      handlers.fetch({ request: { method:'GET', url:'https://x.github.io/tcss-probid/', mode:'navigate', headers:{ get(){ return 'text/html'; } } },
        respondWith(x){ p = x; }, waitUntil(x){ waited = x; } });
      Promise.resolve(p).then(r => res({ r, waited, put }));
    }); }, CACHED, FRESH };
}
(async () => {
  console.log('── r343 page load never hangs on a weak signal ──');
  let w = makeWorker('hang', true), t0 = Date.now(), out = await w.go();
  ok('weak signal (request hangs) + cached shell → cached shell in ~the time limit, not a white screen', out.r === w.CACHED && Date.now() - t0 < 1000);
  w = makeWorker('fail', true); out = await w.go();
  ok('no signal (airplane: request fails) → cached shell, as before', out.r === w.CACHED);
  w = makeWorker('fast', true); out = await w.go();
  ok('good signal → fresh page from the network, cache refreshed', out.r === w.FRESH);
  w = makeWorker('slowfresh', true); out = await w.go(); await new Promise(r => setTimeout(r, 250));
  ok('slow-but-working signal → cached shell now, fresh copy still saved in the background for next time', out.r === w.CACHED && out.put.indexOf(w.FRESH) >= 0 && !!out.waited);
  w = makeWorker('slowfresh', false); out = await w.go();
  ok('no cached shell yet → keeps waiting for the network (nothing else to show)', out.r === w.FRESH);
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
