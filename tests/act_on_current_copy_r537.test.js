// r537 — after a confirm/prompt, act on the record the page holds NOW (a download may have replaced it while the window was open).
// Story 5: Approve & lock saved the lock from old copies; the page kept the days unlocked and Mark Processed stayed grey.
const fs = require('fs'), path = require('path');
const P = fs.readFileSync(process.env.R537_PY || path.join(__dirname, '..', 'js', 'payroll.js'), 'utf8');
const F = fs.readFileSync(process.env.R537_F || path.join(__dirname, '..', 'js', 'field.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
function fnSrc(src, head){ const i = src.indexOf(head); return src.slice(i, src.indexOf('\n}\n', i) + 3); }
(async () => {
  // 1) Approve & lock while a download swaps the day records
  const lockSrc = fnSrc(P, 'async function payrollLockAllFor(techName){');
  const ctx = { DB: { workDays: [ { id:'d1', techName:'T', date:'2026-12-01', totalPaidMins:480 } ] }, pushed: [] };
  const run = new Function('ctx', 'var DB=ctx.DB; function hasPermission(){return true;} function _writesBlocked(){return false;}' +
    'function _pyPeriod(){return {startStr:"2026-11-23",endStr:"2026-12-06"};} function _pyFmtDate(s){return s;}' +
    'function buildPayroll(){ return [{ name:"T", unlocked: DB.workDays.filter(function(d){ return !d.dayLocked; }) }]; }' +
    'async function _pyConfirm(){ DB.workDays = [ { id:"d1", techName:"T", date:"2026-12-01", totalPaidMins:480 } ]; return true; }' +   // the download lands while the window is open
    'function _lockActor(){ return {name:"Owner",canCorrect:true}; } function _applyDayLock(d){ d.dayLocked=true; return {ok:true}; }' +
    'function _pushWorkDayToCloud(d){ ctx.pushed.push(d); } function saveDB(){} function renderPayrollTab(){} function showToast(){}' + lockSrc + '; return payrollLockAllFor("T");');
  await run(ctx);
  ok(ctx.DB.workDays[0].dayLocked === true, 'the day the page holds now is locked');
  ok(ctx.pushed.length === 1 && ctx.pushed[0] === ctx.DB.workDays[0], 'the copy that is saved is the one on the page');
  // 2) a clock-request decision after the copy was replaced
  const decSrc = fnSrc(F, 'async function _crSetDecision(r, status, entryId){');
  const c2 = { DB: { clockRequests: [ { id:'cr1', status:'pending' } ] } };
  const old = c2.DB.clockRequests[0]; c2.DB.clockRequests = [ { id:'cr1', status:'pending' } ];   // replaced by a download
  old.denyReason = 'off that day';
  await new Function('ctx','old', 'var DB=ctx.DB, _currentUser={full_name:"Test Office"}, _sb=null; function saveDB(){} function showToast(){} function renderClockExceptions(){} function attnRender(){}' + decSrc + '; return _crSetDecision(old, "denied", null);')(c2, old);
  ok(c2.DB.clockRequests[0].status === 'denied' && c2.DB.clockRequests[0].denyReason === 'off that day', 'the request on the page is denied, with the reason');
  ok(/r=\(DB\.clockRequests\|\|\[\]\)\.find\(function\(x\)\{ return x\.id===id; \}\)\|\|r;/.test(F), 'Cancel request acts on the current copy');
  ok(/others=others\.map\(function\(o\)\{ return \(DB\.workDays\|\|\[\]\)\.find/.test(P), 'keep-one-of-a-duplicate acts on the current copies');
  console.log((fail ? '✗' : '✓') + ' act_on_current_copy_r537: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
