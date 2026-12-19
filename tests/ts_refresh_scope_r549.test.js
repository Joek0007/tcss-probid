// r549 — Timesheets "↻ Refresh" downloads only the timesheet tables (was the whole app: 80 requests, ~20 s).
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const A = R('js/auth.js'), F = R('js/field.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r549 Timesheets Refresh downloads only timesheet tables ──');
(async () => {
  const impl = grab(A, '_syncAllFromCloudImpl', 'async function ');
  ['_pullOfficeTimeEntries(errors, delTime)', '_pullOfficeWorkDays(errors)', '_pullCollectionKeys(errors, _COLLECTION_KEYS)', '_pullTimeOffRequests(errors)']
    .forEach(c => ok(impl.indexOf('await ' + c) >= 0, 'the full download still runs ' + c.split('(')[0]));
  ok(!/from\('time_entries'\)|from\('app_work_days'\)|from\('time_off_requests'\)/.test(impl), 'the full download has no second copy of those downloads');
  ok(/scope === 'timesheets' \? _syncTimesheetsImpl\(\) : _syncAllFromCloudImpl\(silent\)/.test(A), 'syncAllFromCloud picks the timesheets-only path by scope, inside the same lock');
  ok(/if \(scope !== 'timesheets'\) \{ _syncAgain = true; return _syncInFlight; \}/.test(A) && /_prev\.catch\(function\(\)\{\}\)\.then\(function\(\)\{ return syncAllFromCloud\(silent, 'timesheets'\); \}\)/.test(A), 'r550: a Refresh during a running download waits for it, then fetches the timesheet tables fresh (no extra full download)');
  ok(/syncAllFromCloud\(true, 'timesheets'\)/.test(grab(F, 'tsRefreshFromCloud', 'async function ')), 'Timesheets Refresh asks for the timesheets scope');

  // run _syncTimesheetsImpl with fakes: office person → only the four timesheet pulls, all started together
  const calls = []; let running = 0, maxRun = 0;
  const pull = name => async (...a) => { calls.push({ name, a }); running++; maxRun = Math.max(maxRun, running); await new Promise(r => setTimeout(r, 20)); running--; };
  const c = { window:{}, console:{ warn(){}, log(){} }, DB:{ deletedIds:{ timeEntries:['x1'] } }, _sb:{}, _currentUser:{ role:'office' },
    _ensureSaveDBWrapped(){}, _scheduleLocalPersist(){}, pushAllToCloud(){}, setTimeout, clearTimeout, Promise,
    _collectionsPerRow: () => true, _COLLECTION_KEYS:['invTransfers','checkoutLog','absences','lunchFlags','timeCorrections','payrollLog','leaveForfeiture','clockRequests','geoReviews'],
    _pullOfficeTimeEntries: pull('te'), _pullOfficeWorkDays: pull('wd'), _pullCollectionKeys: pull('coll'), _pullTimeOffRequests: pull('tor'),
    _syncAllFromCloudImpl: async () => { calls.push({ name:'FULL' }); } };
  c.window.CollectionsDB = {};
  vm.createContext(c);
  const tsKeys = A.match(/var _TS_COLLECTION_KEYS = \[[^\]]*\];/)[0];
  vm.runInContext(tsKeys + grab(A, '_syncTimesheetsImpl', 'async function '), c);
  const res = await vm.runInContext('_syncTimesheetsImpl()', c);
  ok(calls.map(x => x.name).sort().join() === 'coll,tor,te,wd'.split(',').sort().join(), 'office: only time entries, work days, clock collections, time-off requests are downloaded');
  ok(maxRun === 4, 'all four start together (not one after another)');
  const coll = calls.find(x => x.name === 'coll');
  ok(coll && coll.a[1].join() === 'absences,lunchFlags,timeCorrections,payrollLog,leaveForfeiture,clockRequests,geoReviews', 'collections: only the clock/payroll ones (no tool transfers, no checkout log)');
  ok(calls.find(x => x.name === 'te').a[1].join() === 'x1', 'deleted time entries stay deleted');
  ok(c.window._syncInProgress === true && res && res.scope === 'timesheets', 'marks a download in progress (the lock clears it) and reports its scope');

  // technician → their usual small download
  calls.length = 0; c._currentUser = { role:'helper_tech' };
  await vm.runInContext('_syncTimesheetsImpl()', c);
  ok(calls.map(x => x.name).join() === 'FULL', 'a technician keeps their own (already small) download');

  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
