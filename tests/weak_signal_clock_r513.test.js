// r513 — Dawn 12/17: PT couldn't clock in on a weak signal. Runs the REAL functions from auth.js / field.js.
const fs = require('fs'), path = require('path'), vm = require('vm');
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
const F = fs.readFileSync(path.join(__dirname, '..', 'js', 'field.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name); const a = src.lastIndexOf('\n', i) + 1; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(a, j + 1); }
(async () => {
  // 1) the version gate lets clock tables through and still blocks others
  const store = {};
  const ctx = { window: {}, console: { warn(){}, error(){}, log(){} }, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    setTimeout, clearTimeout, Promise, URL, JSON, Proxy, Symbol, String };
  vm.createContext(ctx);
  const gateSrc = A.match(/var _GATE_EXEMPT[^\n]*\n/)[0] + grab(A, '_writesBlocked') + grab(A, '_makeBlockedBuilder') + grab(A, '_installWriteGate') +
    'var _WRITE_RPCS = {};';
  vm.runInContext(gateSrc, ctx);
  const sent = [];
  const fake = { from: t => ({ upsert: r => { sent.push(t); return Promise.resolve({ error: null, status: 201 }); }, update(){ return { eq(){ sent.push(t); return Promise.resolve({ error: null }); } }; } }), rpc(){ return Promise.resolve({}); } };
  const sb = vm.runInContext('_installWriteGate', ctx)(fake);
  ctx.window._appWritesBlocked = true;
  await sb.from('time_events').upsert({});
  await sb.from('clock_sessions').upsert({});
  const r3 = await sb.from('customers').upsert({});
  ok(sent.includes('time_events') && sent.includes('clock_sessions'), 'old build: clock punches still reach the server');
  ok(!sent.includes('customers') && /suppressed/.test(r3.statusText), 'old build: other writes still held back');

  // 2) _pbTimed gives up on a hung request
  vm.runInContext(grab(A, '_pbTimed'), ctx);
  const t0 = Date.now(); const r = await vm.runInContext('_pbTimed', ctx)(new Promise(() => {}), 150, () => 'fallback');
  ok(r === 'fallback' && Date.now() - t0 < 1000, 'a hung request gives up after its time limit');
  ok(/_pbSessionTimed\(6000\)\.then/.test(A) && /__pbStartupRan/.test(A), 'start-up sign-in check has a 6 s limit and runs once');
  ok(/_pbSessionTimed\(6000\);\s+\/\/ r513/.test(A), 'profile load uses the timed sign-in check');
  ok(/_pbTimed\(_sb\.from\('profiles'\)/.test(A), 'profile read has a time limit (falls to the saved profile)');

  // 3) stored session read from this device
  ctx.SUPABASE_URL = 'https://abcref.supabase.co';
  vm.runInContext(grab(A, '_pbStoredSession'), ctx);
  store['sb-abcref-auth-token'] = JSON.stringify({ access_token: 'x', user: { id: 'u1' } });
  const s = vm.runInContext('_pbStoredSession()', ctx);
  ok(s && s.user.id === 'u1', 'the sign-in kept on the device is found with no signal');

  // 4) the clock queue never drops a held-back or failed punch
  ok(/suppressed[\s\S]{0,120}return false/.test(grab(F, '_clockApplyOp')), 'a held-back punch is kept in the queue, not counted as sent');
  ok(/window\._netDown = true/.test(grab(F, '_clockApplyOp')) && /_netIsDown\(\)/.test(grab(F, '_updateConnPill')), 'a failed send makes the pill say Offline');
  ok(/setInterval\(function\(\)\{ try \{\s*if \(_clockPending\(\) > 0\) _clockFlush\(\);/.test(F), 'queued punches retried every 30 s');   // r548: the loop also retries day records
  const W = grab(F, '_weakSignalUpdate');
  ok(/No need to tap again, close the app or use airplane mode/.test(W), 'weak signal: plain message tells the person their punch is saved and not to retry');
  ok(/__pbSessionFromDevice === true/.test(W) && /if \(!show\)\{ if \(el\) el\.remove\(\)/.test(W), 'message shows while sends fail or the app runs from the phone, and goes away by itself');
  ok(/_weakSignalUpdate\(\);\n\}/.test(grab(F, '_updateConnPill')), 'message refreshed with the connection pill (every 3 s)');

  // 5) the queue: a punch tapped while a send is hanging is NOT lost, and the screen doesn't wait
  {
    const st = {}; const sentOps = []; let release; const gate = new Promise(r => release = r); let first = true;
    const c2 = { window: {}, console: { warn(){}, log(){} }, localStorage: { getItem: k => st[k] ?? null, setItem: (k, v) => { st[k] = String(v); } },
      navigator: { onLine: true }, document: undefined, JSON, Promise, setTimeout, clearTimeout, String };
    vm.createContext(c2);
    vm.runInContext("var _CLOCK_QUEUE_KEY='q'; var _sb={}; var _clockFlushing=false; function _updateConnPill(){}; function _pbTimed(p){return p;};" +
      grab(F, '_clockQueueGet') + grab(F, '_clockQueueSet') + grab(F, '_clockPending') + grab(F, '_clockOnline') + grab(F, '_netIsDown') +
      grab(F, '_clockApplyOp') + grab(F, '_clockFlush') + grab(F, '_clockSubmit') + grab(F, '_clockTapOk'), c2);
    c2._sb.from = () => ({ upsert: row => ({ then: (a, b) => (first ? (first = false, gate) : Promise.resolve()).then(() => { sentOps.push(row.id); return { error: null }; }).then(a, b) }) });
    const t0 = Date.now();
    await c2._clockSubmit({ kind: 'time_event', row: { id: 'A' } });
    ok(Date.now() - t0 < 200, 'the screen does not wait for the server after a punch');
    await c2._clockSubmit({ kind: 'time_event', row: { id: 'B' } });   // tapped while A is still hanging
    ok(c2._clockPending() === 2, 'both punches are kept on the phone while the first send hangs');
    release(); await new Promise(r => setTimeout(r, 50)); await c2._clockFlush(); await new Promise(r => setTimeout(r, 50));
    ok(sentOps.join(',') === 'A,B' && c2._clockPending() === 0, 'when the signal returns, both punches are sent in order — none lost');
    c2._clockState = { status: 'at_homebase', jobId: 'A' };
    const t1 = c2._clockTapOk('x'), t2 = c2._clockTapOk('x'); c2._clockState.jobId = 'B'; const t3 = c2._clockTapOk('x');
    ok(t1 === true && t2 === false && t3 === true, 'the same button again within 2 s with nothing changed is ignored; once the clock moved on it works');
  }
  ok(!/await _sb\.from\('clock_sessions'\)\.update/.test(F), 'break / lunch no longer write straight to the server (they use the queue)');
  // r516: live 12/17 the queue emptied but the pill stayed on Offline — once nothing waits, Offline must clear
  { const c3 = { window: { _netDown: true }, console: { warn(){}, log(){} }, localStorage: { getItem: () => '[]', setItem(){} }, navigator: { onLine: true }, JSON, Promise, setTimeout };
    vm.createContext(c3);
    vm.runInContext("var _CLOCK_QUEUE_KEY='q'; var _sb={}; function _updateConnPill(){}\n" + grab(F, '_clockQueueGet') + grab(F, '_clockOnline') + 'var _clockFlushing = false;\n' + grab(F, '_clockFlush'), c3);
    await vm.runInContext('_clockFlush()', c3);
    ok(c3.window._netDown === false, 'nothing left waiting to send → the pill does not stay on Offline'); }
  const WT = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
  ok(/if \(_r && _r\.error\) failed\.push\(ev\)/.test(WT) && !/if \(!_isOnline\) \{\s+queueOfflineEvent/.test(WT), 'one punch queue only; the old one keeps refused saves');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
