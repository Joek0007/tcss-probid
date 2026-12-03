// r327 — fixes found driving payroll live on staging (2026-12-03):
//  B7 banner names who is blocked · B8 reopening a processed day needs a reason; re-lock re-seals
//  B9 "changed after processing" warning · B10 every shift on a day shows/locks (was only the first record)
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const pay = fs.readFileSync(__dirname + '/../js/payroll.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(src.slice(i-6,i)==='async ') i-=6; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r327 live-test fixes ──');
Object.assign(global, P);
eval(slice(wt,'_dayIsLocked')); eval(slice(wt,'_applyDayLock'));
global._dayIsLocked=_dayIsLocked; global._applyDayLock=_applyDayLock;
['_isDayProcessed','_dayRecords','_dayLockState','_dayEditBlockMsg','_findOrCreateWorkDay','_lockActor','_afterLockChange','lockDay','unlockDay','_tsDayShifts','_tsShiftSpan','_dayLockControlHTML']
  .forEach(function(n){ eval('global.'+n+'='+slice(field,n).replace(/^async function \w+/,'async function').replace(/^function \w+/,'function')); });
var toasts=[], pushed=[], audits=[], askAnswer=null;
global.showToast=function(m,t){ toasts.push(t+':'+m); };
global._pushWorkDayToCloud=function(d){ pushed.push(d.id); };
global.saveDB=function(){}; global.formatDate=function(d){return d;}; global.escHtml=function(s){return String(s);};
global.auditLog=function(a,b,c,d){ audits.push([a,d]); };
global._pyAskText=function(){ return Promise.resolve(askAnswer); };
var perms={'time.correct':1,'payroll.unlock':1}; global.hasPermission=function(k){ return !!perms[k]; };
global._currentUser={full_name:'Test Owner'};

(async function(){
// ---- B10: two shifts on one day ----
global.DB={ payrollLog:[], workDays:[
  {id:'L1',techName:'Lisa',date:'2026-11-18',totalPaidMins:240,events:[{type:'day_start',time:'2026-11-18T12:00:00Z'},{type:'day_end',time:'2026-11-18T16:00:00Z'}]},
  {id:'L2',techName:'Lisa',date:'2026-11-18',totalPaidMins:180,events:[{type:'day_start',time:'2026-11-18T18:00:00Z'},{type:'day_end',time:'2026-11-18T21:00:00Z'}]} ]};
var sh=_tsDayShifts(DB.workDays,'Lisa','2026-11-18');
ok('detail view sees both shifts (4 h + 3 h)', sh.length===2 && sh[0].id==='L1' && sh[1].id==='L2');
ok('shift time span shown', /7:00 AM — 11:00 AM/.test(_tsShiftSpan(sh[0])));
var ren=slice(field,'_renderDetailView');
ok('detail view and day total use every shift', /_tsDayShifts\(workDays, techName, date\)/.test(ren) && /_tsTechDayTotal\(workDays, byDate\[date\]\[tn\]/.test(ren) && /'Shift '\+\(\+\+_nShift\)/.test(ren));   // r328 form
lockDay('Lisa','2026-11-18');
ok('Lock locks BOTH shifts (was only the first)', DB.workDays.every(function(d){return d.dayLocked;}));
ok('both locked records pushed to cloud', pushed.indexOf('L1')>=0 && pushed.indexOf('L2')>=0);
DB.workDays[1].dayLocked=false;
ok('day reads locked if any shift is locked', _dayLockState('Lisa','2026-11-18').locked===true);
ok('edit gate blocks when any shift is locked', !!_dayEditBlockMsg('Lisa','2026-11-18'));
await unlockDay('Lisa','2026-11-18');
ok('Unlock unlocks both shifts, no reason asked (not processed)', DB.workDays.every(function(d){return !d.dayLocked;}) && !audits.length);

// ---- B8: reopen a processed day ----
DB.payrollLog=[{tech:'Lisa',ppStart:'2026-11-09',ppEnd:'2026-11-22'}];
ok('processed day is sealed', _dayLockState('Lisa','2026-11-18').sealed===true);
askAnswer=null; await unlockDay('Lisa','2026-11-18');
ok('cancel the reason box → stays sealed', _dayLockState('Lisa','2026-11-18').sealed===true);
askAnswer='   '; await unlockDay('Lisa','2026-11-18');
ok('blank reason refused → stays sealed', _dayLockState('Lisa','2026-11-18').sealed===true && /reason is required/.test(toasts.slice(-1)[0]));
askAnswer='Missed a punch'; await unlockDay('Lisa','2026-11-18');
ok('with a reason → both shifts reopened', DB.workDays.every(function(d){return d.payrollUnlocked && !_dayIsLocked(d,true);}));
ok('reason kept in each shift\'s lock audit', DB.workDays.every(function(d){ var a=d.lockAudit[d.lockAudit.length-1]; return a.reason==='Missed a punch' && a.afterProcessed; }));
ok('reopen written to the audit log', audits.some(function(a){ return a[0]==='payroll_day_reopened' && a[1].reason==='Missed a punch'; }));
lockDay('Lisa','2026-11-18');
ok('locking it again re-seals it (payroll.unlock needed again)', _dayLockState('Lisa','2026-11-18').sealed===true);
perms={'time.correct':1}; askAnswer='x'; await unlockDay('Lisa','2026-11-18');
ok('office without payroll.unlock cannot reopen the re-sealed day', DB.workDays.every(function(d){return d.dayLocked;}) && /Unlock Processed Payroll/.test(toasts.slice(-1)[0]));
ok('lock control shows the sealed badge', /Payroll sealed/.test(_dayLockControlHTML('Lisa','2026-11-18')));

// ---- B9: drift after processing ----
var log={regMins:1440,otMins:0,holMins:480,ptoMins:0,vacMins:0};
ok('no change → no warning', _pyProcessedDrift(log,{regMins:1440,otMins:0,holMins:480,ptoMins:0,vacMins:0}).length===0);
var d=_pyProcessedDrift(log,{regMins:1500,otMins:0,holMins:480,ptoMins:0,vacMins:0});
ok('changed → was → now shown', d.length===1 && /Regular 24\.00 → 25\.00 h/.test(d[0]));
ok('older log rows without totals → no false warning', _pyProcessedDrift({tech:'x'},{regMins:5}).length===0);
ok('payroll card shows the warning for processed people', /Hours changed after this was processed/.test(slice(pay,'renderPayrollTab')));
// ---- B7 ----
ok('banner names the blocked people', /can’t be processed until/.test(slice(pay,'renderPayrollTab')) && /Everyone else can be processed/.test(pay));

console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
