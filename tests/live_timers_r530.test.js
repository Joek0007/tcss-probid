// r530 — the bell poll + auto-download start on every start with a saved sign-in (measured off on staging and prod),
// and opening a work order checks the database for a newer copy.
const fs = require('fs'), path = require('path');
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
const WO = fs.readFileSync(path.join(__dirname, '..', 'js', 'workorders.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const lp = (function(){ const i = A.indexOf('async function loadCurrentUserProfile'); const j = A.indexOf('\nfunction _showPendingApprovalScreen', i); return A.slice(i, j > i ? j : i + 12000); })();
ok((lp.match(/_startLiveTimers\(\)/g) || []).length >= 2, 'profile load (online + offline cache) starts the timers');
const fsrc = A.slice(A.indexOf('function _startLiveTimers(){'), A.indexOf('function startNotifPoll() {'));
let polls = 0, autos = 0;
const run = new Function('ctx', 'var _notifPollTimer=ctx.n, _autoSyncTimer=ctx.a, _sessionTimer=1; function startNotifPoll(){polls++;_notifPollTimer=1;} function startAutoSync(){autos++;_autoSyncTimer=1;} var polls=0,autos=0;' + fsrc + '; _startLiveTimers(); _startLiveTimers(); return [polls,autos];');
const r = run({ n: null, a: null });
ok(r[0] === 1 && r[1] === 1, 'starts each once, a second call does nothing (' + r + ')');
const r2 = run({ n: 5, a: 6 });
ok(r2[0] === 0 && r2[1] === 0, 'already running → left alone');
ok(/if \(!_sessionTimer\) startSessionTimeout\(\);/.test(fsrc), 'r531: the idle timer starts on open too');
ok(/setTimeout\(function\(\)\{ woFreshenOnOpen\(id\); \}, 0\)/.test(WO), 'opening a work order checks for a newer copy');
ok(/if \(tms\(row\.updated_at\) <= tms\(local\.updatedAt\)\) return;/.test(WO), 'a newer unsent edit on this device is never overwritten');
console.log((fail ? '✗' : '✓') + ' live_timers_r530: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
