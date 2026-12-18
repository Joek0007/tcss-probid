// r536 — a day record saved here (approve & lock, correction, lunch deduction) is not replaced by a download that left before
// the save (Story 5: 4 days locked at 04:22:15; a download that left 04:22:11 put them back to unlocked on screen).
const fs = require('fs'), path = require('path');
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
const F = fs.readFileSync(path.join(__dirname, '..', 'js', 'field.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const push = F.slice(F.indexOf('async function _pushWorkDayToCloud(wd) {'), F.indexOf('async function _flushUnsentWorkDays'));
ok(/_lwBegin\('app_work_days', wd\.id\);[\s\S]*await _wdUpsertSafe\(row\)[\s\S]*finally \{ if \(typeof _lwEnd==='function'\) _lwEnd\('app_work_days', wd\.id\); \}/.test(push), 'a day save marks itself before its first wait and when it ends');
const pull = A.slice(A.indexOf('// 10b. Work Days'), A.indexOf('// 10c. Invoices'));
ok(/var _wdPullAt = Date\.now\(\);[\s\S]*_sbSelectAll\(function\(\)\{ return _sb\.from\('app_work_days'\)/.test(pull), 'the download notes when it leaves');
ok(/_lwSince\('app_work_days', row\.id, _wdPullAt\)\) return lw;/.test(pull), 'a day saved after the download left keeps the local copy');
ok(/!\(typeof _lwSince==='function' && _lwSince\('app_work_days', m\.id, _wdPullAt\)\)\) _officeMarkSynced/.test(pull), '…and is not marked as confirmed by the old copy');
// behaviour of the marks (same helpers as r420)
const helpers = A.slice(A.indexOf('function _lwBegin('), A.indexOf('function _lwSince(')) + A.slice(A.indexOf('function _lwSince('), A.indexOf('\n', A.indexOf('function _lwSince(')));
const t = new Function('var _localWrite={};' + helpers + '; var pulled=Date.now()-5; _lwBegin("app_work_days","d1"); var during=_lwSince("app_work_days","d1",pulled); _lwEnd("app_work_days","d1"); var after=_lwSince("app_work_days","d1",pulled); var later=_lwSince("app_work_days","d1",Date.now()+10); var other=_lwSince("app_work_days","d2",pulled); return [during,after,later,other];')();
ok(t[0] && t[1] && !t[2] && !t[3], 'marks: during save yes, after save (download older) yes, download newer no, untouched day no (' + t + ')');
console.log((fail ? '✗' : '✓') + ' workday_late_download_r536: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
