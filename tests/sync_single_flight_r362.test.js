// r362 — prod 2026-12-04: full syncs stacked (~17 in 8 min) and froze the page; a confirmed time-entry delete never left it.
// Runs the REAL syncAllFromCloud wrapper + _syncDataOnReturn from auth.js against a stub impl.
const fs = require('fs');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(src, start, endMarker){ const i = src.indexOf(start); const j = src.indexOf(endMarker, i); return src.slice(i, j); }
console.log('── r362 one full sync at a time ──');
const wrapper = grab(auth, 'var _syncInFlight = null', 'async function _syncAllFromCloudImpl');
const ret = grab(auth, 'var _lastReturnSyncAt = 0;', '// Keep the notification bell live');
(async function(){
  const timers = [];
  const ctx = { window: {}, setTimeout: (f) => timers.push(f), runs: 0, release: null, throwNext: false };
  const mk = new Function('ctx', `
    var window = ctx.window, setTimeout = ctx.setTimeout, Date = globalThis.Date;
    async function _syncAllFromCloudImpl(silent){ ctx.runs++; window._syncInProgress = true;
      if (ctx.throwNext){ ctx.throwNext=false; throw new Error('boom'); }
      await new Promise(r => ctx.release = r); }
    ${wrapper}
    var _sb = {}, _currentUser = {}, document = { activeElement: null, querySelector: () => null };
    var syncCalls = 0; var _origSync = syncAllFromCloud; syncAllFromCloud = function(s){ syncCalls++; return _origSync(s); };
    ${ret}
    return { sync: function(s){ return syncAllFromCloud(s); }, ret: _syncDataOnReturn, st: function(){ return { inflight: !!_syncInFlight, again: _syncAgain, last: _lastSyncDoneAt, calls: syncCalls }; },
             setLastDone: function(v){ _lastSyncDoneAt = v; }, setLastRet: function(v){ _lastReturnSyncAt = v; } };`);
  const api = mk(ctx);
  const p1 = api.sync(true), p2 = api.sync(true), p3 = api.sync(true);
  ok('three calls while one runs → ONE run', ctx.runs === 1);
  ok('the extra calls share the running promise', p1 === p2 && p2 === p3);
  ok('one follow-up queued (not two)', api.st().again === true);
  ctx.release(); await p1;
  ok('flag cleared when the run ends', ctx.window._syncInProgress === false && api.st().inflight === false);
  ok('exactly one follow-up scheduled', timers.length === 1);
  timers.shift()(); ok('follow-up runs once', ctx.runs === 2); ctx.release(); await new Promise(r=>setImmediate(r));
  ok('no further follow-ups', timers.length === 0);
  // crash mid-sync must not leave the flag on
  ctx.throwNext = true; let threw = false; try { await api.sync(true); } catch(e){ threw = true; }
  ok('a crashing sync still clears _syncInProgress (pushes keep working)', threw && ctx.window._syncInProgress === false && api.st().inflight === false);
  // return-to-tab rules
  api.setLastDone(Date.now()); api.setLastRet(0); const before = ctx.runs; api.ret();
  ok('returning to the tab within 60 s of the last sync does NOT start another', ctx.runs === before);
  api.setLastDone(Date.now() - 61000); api.setLastRet(0); api.ret();
  ok('after 60 s, returning to the tab syncs', ctx.runs === before + 1);
  api.setLastDone(0); api.setLastRet(0); api.ret();
  ok('returning while a sync is running does NOT start another', ctx.runs === before + 1);
  ctx.release();
  // restore point throttle + delete order
  ok('pre-sync restore point at most every 10 minutes', /_saveRestorePoint === 'function' && Date\.now\(\) - \(window\._lastRestorePointAt\|\|0\) > 600000/.test(auth));
  const del = grab(field, 'async function deleteTimeEntry', '// Single source of truth for the time_entries row shape');
  ok('delete sends the cloud update BEFORE the local save', del.indexOf("_sb.from('time_entries').update({deleted:true") > 0 && del.indexOf("_sb.from('time_entries').update({deleted:true") < del.lastIndexOf('saveDB();'));
  ok('every caller still gets a promise (wrapper returns it)', /return _syncInFlight;\n\}/.test(wrapper));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
