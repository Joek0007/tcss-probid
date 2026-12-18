// r536 — "−30 min" on a lunch flag really takes the missing lunch off that day (it only marked the flag; payroll paid the full day).
const fs = require('fs'), path = require('path');
const W = fs.readFileSync(process.env.R536_WT || path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const i = W.indexOf('function resolveLunchFlag('), j = W.indexOf('\n}\n', i);
const fn = W.slice(i, j + 3);
function run(opts){
  const pushed = [], audits = [], toasts = [];
  const DB = { workDays: JSON.parse(JSON.stringify(opts.days)), lunchFlags: [ Object.assign({ id:'lf1', techName:'TCSS Tech #1', date:'2026-12-01', lunchMins:0, status:'pending_review' }, opts.flag||{}) ] };
  new Function('ctx', 'var DB=ctx.DB, _currentUser={full_name:"Test Owner",role:"owner"};' +
    'function hasPermission(k){ return ctx.perms.indexOf(k)>=0; } function _lfCanResolve(){ return true; } function getTodayISO(){ return "2026-12-17"; }' +
    'function saveDB(){} function loadTimesheets(){} function showToast(m){ ctx.toasts.push(m); } function _pushWorkDayToCloud(d){ ctx.pushed.push(d.id); }' +
    'function auditLog(){ ctx.audits.push([].slice.call(arguments)); } function _dayEditBlockMsg(n,d){ return ctx.block||""; }' + fn + '; resolveLunchFlag("lf1", ctx.action);')
    ({ DB, perms: opts.perms || ['time.approveflag','time.correct'], pushed, audits, toasts, block: opts.block, action: opts.action || 'deduct' });
  return { DB, pushed, audits, toasts };
}
const day = { id:'wd-s-1', techName:'TCSS Tech #1', date:'2026-12-01', totalPaidMins:510, onsiteMins:469, travelMins:40, officeMins:1, lunchMins:0 };
let r = run({ days:[day] });
let d = r.DB.workDays[0], f = r.DB.lunchFlags[0];
ok(d.totalPaidMins === 480, '8.5 h day → 8.0 h (' + d.totalPaidMins + ')');
ok(d.lunchMins === 30 && d.onsiteMins + d.travelMins + d.officeMins === 480, 'minutes moved to lunch, parts still add up');
ok(d.corrections && d.corrections[0].original.totalPaidMins === 510 && /Lunch not taken/.test(d.corrections[0].reason), 'original kept in the correction history');
ok(r.pushed[0] === 'wd-s-1' && r.audits.length === 1, 'saved to the server and written to the audit log');
ok(f.status === 'resolved' && f.deductedMins === 30 && f.workDayId === 'wd-s-1', 'flag resolved with what was taken');
r = run({ days:[day], flag:{ lunchMins:12 } });
ok(r.DB.workDays[0].totalPaidMins === 492, 'a short 12-min lunch takes off only the missing 18 min');
r = run({ days:[day], perms:['time.approveflag'] });
ok(r.DB.workDays[0].totalPaidMins === 510 && r.DB.lunchFlags[0].status === 'pending_review', 'without Edit Time Corrections: nothing changes, flag stays open');
r = run({ days:[day], block:'Pay period already processed' });
ok(r.DB.workDays[0].totalPaidMins === 510 && r.DB.lunchFlags[0].status === 'pending_review', 'a sealed/locked day: refused, flag stays open');
r = run({ days:[day], action:'approve' });
ok(r.DB.workDays[0].totalPaidMins === 510 && r.DB.lunchFlags[0].status === 'resolved', 'Approve changes no time');
r = run({ days:[] });
ok(r.DB.lunchFlags[0].status === 'pending_review', 'no worked day → refused, flag stays open');
console.log((fail ? '✗' : '✓') + ' lunch_deduct_r536: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
