// r550 — a Timesheets Refresh pressed while a background download is running waits for it, then fetches the timesheet
// tables itself (the running download may have left before the newest change). Runs the REAL syncAllFromCloud wrapper.
const fs = require('fs'), path = require('path');
const A = fs.readFileSync(path.join(__dirname, '..', 'js/auth.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
console.log('── r550 Refresh during a running download fetches fresh ──');
const src = A.match(/var _syncInFlight = null, _syncAgain = false, _lastSyncDoneAt = 0;\nfunction syncAllFromCloud\(silent, scope\) \{[\s\S]*?\n\}/);
ok(!!src, 'real syncAllFromCloud found');
(async () => {
  const log = []; let releaseFull;
  const env = { window:{}, setTimeout:(f)=>{ log.push('timer'); }, clearTimeout(){}, _currentUser:{ role:'owner' }, _sb:{},
    _syncAllFromCloudImpl: () => { log.push('full-start'); return new Promise(r => { releaseFull = () => { log.push('full-end'); r(); }; }); },
    _syncTimesheetsImpl: async () => { log.push('ts'); return { scope:'timesheets' }; } };
  const code = src[0] + '\nreturn { syncAllFromCloud, inflight: () => _syncInFlight, again: () => _syncAgain };';
  const M = new Function(...Object.keys(env), code)(...Object.values(env));
  const full = M.syncAllFromCloud(true);
  const ts = M.syncAllFromCloud(true, 'timesheets');
  await new Promise(r => setTimeout(r, 10));
  ok(log.join() === 'full-start', 'while the full download runs, the Refresh waits (nothing extra started)');
  releaseFull(); await full; const res = await ts;
  ok(log.join() === 'full-start,full-end,ts', 'after it ends, the timesheet tables are fetched fresh (' + log.join(' → ') + ')');
  ok(res && res.scope === 'timesheets', 'the Refresh resolves with its own fresh download');
  ok(M.again() === false && !log.includes('timer'), 'no extra full download was queued');
  // no download running → straight to the timesheet tables
  log.length = 0; await M.syncAllFromCloud(true, 'timesheets');
  ok(log.join() === 'ts', 'nothing running → only the timesheet tables');
  const S = fs.readFileSync(path.join(__dirname, 'wo_lifecycle_browser.staging.test.js'), 'utf8');
  ok(/_ls && _ls\.sealed\) return \{ sawJob:true, sealed:true/.test(S), 'smoke: skips the clock steps when today is in a processed pay period (it waited on that dialog for 6 h)');
  ok((S.match(/Promise\.race\(\[/g)||[]).length >= 5, 'smoke: every clock tap has a 15 s limit');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
