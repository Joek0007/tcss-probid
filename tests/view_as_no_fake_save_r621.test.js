// r621 — live check of r620 (View As Test Office → Payroll → Mark Processed) showed "✓ Processed by Test Office" on screen
// while nothing was saved. Payroll actions now stop first (old build or View As), and a View As tab reloads after any
// blocked write so the screen always shows what is really saved.
const fs = require('fs');
const R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const py = R('js/payroll.js'), au = R('js/auth.js');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r621 View As: no fake save ──');
for (const f of ['function markPayrollProcessed(', 'async function payrollKeepRecord(', 'async function payrollGrantHoliday(', 'async function payrollLockAllFor(']) {
  const i = py.indexOf(f), body = py.slice(i, i + 400);
  ok(f.replace(/async |function |\(/g, '') + ' stops first on an old build / View As', i >= 0 && /_staleSaveStop\(\)\) return;/.test(body));
}
ok('a blocked write in a View As tab reloads it once', /function _viewAsReloadSoon\(\)/.test(au) && /_viewAsReloadSoon\(\);\n    return true;/.test(au) && /window\.__vaReloading = true/.test(au) && /location\.reload\(\)/.test(au));
// behaviour: Mark Processed changes nothing when the stop answers true
const fn = py.slice(py.indexOf('function markPayrollProcessed('), py.indexOf('async function payrollKeepRecord('));
const DB = { payrollLog: [] };
new Function('DB', '_staleSaveStop', '_canWorkPayroll', 'hasPermission', fn + '; markPayrollProcessed("Lisa","2026-12-21","2027-01-03");')(DB, () => true, () => true, () => true);
ok('Mark Processed on a stopped build leaves the payroll log untouched', DB.payrollLog.length === 0);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
