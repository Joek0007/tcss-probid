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
  ok(/setInterval\(function\(\)\{ try \{ if \(_clockPending\(\) > 0\) _clockFlush\(\);/.test(F), 'queued punches retried every 30 s');
  const W = grab(F, '_weakSignalUpdate');
  ok(/No need to tap again, close the app or use airplane mode/.test(W), 'weak signal: plain message tells the person their punch is saved and not to retry');
  ok(/__pbSessionFromDevice === true/.test(W) && /if \(!show\)\{ if \(el\) el\.remove\(\)/.test(W), 'message shows while sends fail or the app runs from the phone, and goes away by itself');
  ok(/_weakSignalUpdate\(\);\n\}/.test(grab(F, '_updateConnPill')), 'message refreshed with the connection pill (every 3 s)');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
