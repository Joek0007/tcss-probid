// r535 — a helper (field) tech's own "Forgot to clock?" requests, lunch flags and absences reach the server
// (both push paths returned early for helper_tech, so they stayed on the phone — Story 5, 12/17), plus the
// Story 5 visibility fixes (Payroll shows forgotten / runaway days, Exceptions keeps forgot rows until approved,
// field dashboard card redraws, lunch question names the day).
const fs = require('fs'), path = require('path');
const AUTH = process.env.R535_AUTH || path.join(__dirname, '..', 'js', 'auth.js');
const A = fs.readFileSync(AUTH, 'utf8');
const F = fs.readFileSync(path.join(__dirname, '..', 'js', 'field.js'), 'utf8');
const P = fs.readFileSync(path.join(__dirname, '..', 'js', 'payroll.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };

// behaviour: run the real _pushOwnCollections / _pushBlobsToCloud / pushAllToCloud heads with a stub CollectionsDB
function slice(src, start, end){ const i = src.indexOf(start); if (i < 0) return ''; const j = src.indexOf(end, i + start.length); return src.slice(i, j < 0 ? i + 4000 : j); }
const own = slice(A, 'var _OWN_COLL_KEYS', 'async function _pushBlobsToCloud');
const blobs = slice(A, 'async function _pushBlobsToCloud', '\n  for (var _bk of _BLOB_KEYS)');
const pall = slice(A, 'async function pushAllToCloud', '_ensureSaveDBWrapped();');
ok(own.length > 0, '_pushOwnCollections exists');
async function runAs(role){
  const synced = [];
  const ctx = {
    window: { __collBaselines: {}, CollectionsDB: null },
    DB: { clockRequests: [{ id: 'cr-1' }], lunchFlags: [{ id: 'lf-1' }], absences: [], payrollLog: [{ id: 'p1' }], invTransfers: [] },
    synced
  };
  ctx.window.CollectionsDB = { syncArray: async (k) => { synced.push(k); return {}; } };
  const code = 'var window=ctx.window, DB=ctx.DB, CollectionsDB=ctx.window.CollectionsDB, localStorage={setItem(){}};' +
    'var _sb={}, _currentUser={role:' + JSON.stringify(role) + '};' +
    'function _writesBlocked(){return false;} function _envKey(k){return k;} function setTimeout(){}' +
    'var _COLLECTION_KEYS=["invTransfers","checkoutLog","absences","lunchFlags","timeCorrections","payrollLog","leaveForfeiture","clockRequests"];' +
    'function _isCollKey(k){ return _COLLECTION_KEYS.indexOf(k)>=0; }' +
    own + '\n' + blobs + '\n return "office"; }\n' + pall + '\n return "office"; }\n' +
    'return (async function(){ var a=await _pushBlobsToCloud(); var b=await pushAllToCloud(); return [a,b]; })();';
  const out = await new Function('ctx', code)(ctx);
  return { synced, out };
}
(async function(){
  if (own) {
    const h = await runAs('helper_tech');
    ok(h.synced.filter(k => k === 'clockRequests').length === 2 && h.synced.filter(k => k === 'lunchFlags').length === 2 && h.synced.filter(k => k === 'absences').length === 2,
       'helper tech: both push paths send clockRequests, lunchFlags, absences (' + h.synced.join(',') + ')');
    ok(h.synced.indexOf('payrollLog') < 0 && h.synced.indexOf('invTransfers') < 0, 'helper tech: nothing else (payrollLog/invTransfers not touched)');
    ok(h.out[0] !== 'office' && h.out[1] !== 'office', 'helper tech: the office push never runs');
    const o = await runAs('back_office');
    ok(o.synced.length === 0 && o.out[0] === 'office' && o.out[1] === 'office', 'office roles keep their own full push path');
  } else { ok(false, 'helper tech push path present'); }
  ok(/_currentUser\.role === 'helper_tech'\)\{ setTimeout\(function\(\)\{ try \{ _pushOwnCollections\(\); \}/.test(A), 'after the first download a helper tech sends what was kept on the phone');

  // Story 5 visibility
  ok(/r535: a forgotten or runaway clock is visible here too/.test(P) && /d\.autoStopped\) issues\.push/.test(P) && /d\.forgotOut && !d\.approved/.test(P), 'Payroll lists auto-stopped and forgotten-clock-out days per person');
  ok(/if \(!w \|\| !w\.forgotOut \|\| w\.approved \|\| w\.dayLocked\) return;/.test(F) && !/w\.forgotOut \|\| w\.approved \|\| \(w\.date\|\|''\)<_crDaysAgo\(14\)/.test(F), 'Exceptions keeps a forgotten day until it is approved (no 14-day cut-off)');
  ok(/r535: the field dashboard's Clock Status card/.test(F) && /wtRenderTechDashboard\(\); \} catch\(e\)\{\} \}, 0\)/.test(F), 'clock state change redraws the field dashboard');
  ok(/if \(opts && _localDateStr\(now\) !== getTodayISO\(\)\) _clockState\.todayEvents=\[\];/.test(F), "an earlier day's punches leave today's activity log");
  ok(/You did not record a lunch break '\+\(function\(\)/.test(F) && !/You did not record a lunch break today\.'/.test(F), 'lunch question names a past day');

  ok(/date:\(\(typeof _clockDayDate==='function'\)\?_clockDayDate\(\):getTodayISO\(\)\)/.test(F), 'a lunch flag is dated by the shift, not the day it was answered');
  ok(/async function tsRefreshFromCloud\(btn\)\{[\s\S]{0,300}await syncAllFromCloud\(true(, 'timesheets')?\)/.test(F) && /onclick="tsRefreshFromCloud\(this\)">↻ Refresh/.test(require('fs').readFileSync(require('path').join(__dirname,'..','index.html'),'utf8')), 'Timesheets Refresh downloads before redrawing');
  console.log((fail ? '✗' : '✓') + ' helper_tech_own_collections_r535: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
