// r328 — found driving payroll live on staging (2026-12-03):
//  B11 adding a manual entry to a clocked day overwrote the clock record (8 h day → 1 h)
//  B12 the old All Timesheets table repainted the panel after every save ("No timesheet data for <today>")
//  B14 time corrections skipped the permission + lock/seal checks
//  B15 "Correct" opened a dialog that didn't exist; it now exists and works in hours
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r328 live-test fixes ──');
Object.assign(global, P);
['_isClockEntry','_manualDayId','_pushManualDay','_rebuildDaySummary','_tsDayShifts','_tsTechDayTotal','_isDayProcessed','_dayRecords','_dayLockState','_dayEditBlockMsg']
  .forEach(function(n){ eval('global.'+n+'='+slice(field,n).replace(/^function \w+/,'function')); });
eval(slice(wt,'_dayIsLocked')); global._dayIsLocked=_dayIsLocked;
global.saveDB=function(){};
const D='2026-11-23', PER={startStr:'2026-11-23', endStr:'2026-12-06'};
function clockRec(){ return {id:'wd-1797000014000',techName:'Isai Ramirez',date:D,totalPaidMins:480,officeMins:480,onsiteMins:0,travelMins:0,
  events:[{type:'day_start',time:'2026-11-23T12:00:00Z'},{type:'day_end',time:'2026-11-23T20:00:00Z'}]}; }
function paid(){ return computeTechPayroll(DB.workDays,'Isai Ramirez',PER).totals; }

// ---- B11 ----
global.DB={ payrollLog:[], workDays:[clockRec()], timeEntries:[
  {id:'te-clock-u-'+D,techName:'Isai Ramirez',date:D,entryType:'office',totalMins:480,isManual:false,clockIn:'x',source:'clock'} ]};
DB.timeEntries.push({id:'te-1',techName:'Isai Ramirez',date:D,entryType:'office',totalMins:60,isManual:true});
_rebuildDaySummary('Isai Ramirez', D);
ok('clock record keeps its 8 h after a 1 h manual entry (was overwritten to 1 h)', DB.workDays[0].totalPaidMins===480 && !DB.workDays[0].hasManualEntries);
var mrec=DB.workDays.find(function(d){ return d.id==='wd-IsaiRamirez-'+D; });
ok('the manual hour lives in its own record wd-<Name>-<date>', !!mrec && mrec.totalPaidMins===60 && mrec.hasManualEntries);
var t=paid();
ok('payroll pays 8 h clocked + 1 h added = 9 h', t.regMins===540);
ok('All Timesheets day total = 9 h, same as payroll', _tsTechDayTotal(DB.workDays, DB.timeEntries, 'Isai Ramirez', D)===540);
DB.timeEntries.push({id:'te-2',techName:'Isai Ramirez',date:D,entryType:'travel',totalMins:30,isManual:true});
_rebuildDaySummary('Isai Ramirez', D);
ok('a second manual entry updates the same manual record (90 min), clock untouched', mrec.totalPaidMins===90 && DB.workDays[0].totalPaidMins===480 && DB.workDays.length===2);
DB.timeEntries.filter(function(e){return e.isManual;}).forEach(function(e){ e.deleted=true; });
_rebuildDaySummary('Isai Ramirez', D);
ok('deleting all manual entries zeroes only the manual record', mrec.totalPaidMins===0 && DB.workDays[0].totalPaidMins===480);
ok('…and payroll goes back to 8 h', paid().regMins===480);

// vacation record on the same date is never overwritten
global.DB={ payrollLog:[], workDays:[{id:'wd-toff-tor1-'+D,techName:'Rashun Allmond',date:D,dayType:'pto',totalPaidMins:480,ptoMins:480,approved:true}],
  timeEntries:[{id:'te-3',techName:'Rashun Allmond',date:D,entryType:'office',totalMins:120,isManual:true}]};
_rebuildDaySummary('Rashun Allmond', D);
ok('approved PTO record keeps its 8 h when an entry is added that day', DB.workDays[0].totalPaidMins===480 && DB.workDays[0].ptoMins===480);
var rt=computeTechPayroll(DB.workDays,'Rashun Allmond',PER).totals;
ok('payroll: 8 h PTO + 2 h worked', rt.ptoMins===480 && rt.regMins===120);

// prod-format legacy manual record (wd-<Name>-<date>, no events) is updated in place, not duplicated
global.DB={ payrollLog:[], workDays:[{id:'wd-ErnieJohnson-2026-11-24',techName:'Ernie Johnson',date:'2026-11-24',totalPaidMins:60,officeMins:60,hasManualEntries:true}],
  timeEntries:[{id:'te-4',techName:'Ernie Johnson',date:'2026-11-24',entryType:'office',totalMins:90,isManual:true}]};
_rebuildDaySummary('Ernie Johnson','2026-11-24');
ok('existing manual record (prod id format) is updated in place', DB.workDays.length===1 && DB.workDays[0].totalPaidMins===90);

// summary only lets entries replace the MANUAL record
var sum=slice(field,'_renderAllEmployeesSummary');
ok('summary keeps clock/leave records when manual entries exist', /hasEntries = d\.id===_manualDayId\(d\.techName, d\.date\)/.test(sum));
var det=slice(field,'_renderDetailView');
ok('detail view lists every record + manual entries, total via _tsTechDayTotal', /_tsTechDayTotal\(workDays, techEntries, techName, date\)/.test(det) && /_tsTechDayTotal\(workDays, byDate\[date\]\[tn\]/.test(det) && /openTimeCorrectionModal/.test(det));

// ---- B12 ----
ok('loadTimesheets hands All Timesheets to renderAllTimesheetsTab (old table no longer repaints it)', /else if \(typeof renderAllTimesheetsTab==='function'\) \{\s*\/\/ r328/.test(field));

// ---- B14 / B15 ----
ok('correction dialog exists with all its fields', /id="modal-time-correction"/.test(html) && ['tc-total','tc-onsite','tc-travel','tc-lunch','tc-reason','tc-workday-id'].every(function(i){ return html.indexOf('id="'+i+'"')>=0; }));
var els={}; global.document={ getElementById:function(id){ return els[id]||(els[id]={value:'',textContent:''}); } };
var toasts=[], pushed=[], modal=null; global.showToast=function(m,t){toasts.push(t+':'+m);}; global.closeModal=function(){}; global.openModal=function(id){modal=id;};
global.loadTimesheets=function(){}; global._pushWorkDayToCloud=function(d){pushed.push(d.id);}; global.auditLog=function(){}; global.formatDate=function(d){return d;};
global._currentUser={full_name:'Test Owner'}; var perms={'time.correct':1}; global.hasPermission=function(k){return !!perms[k];};
eval(slice(wt,'openTimeCorrectionModal')); eval(slice(wt,'saveTimeCorrection'));
global.DB={ payrollLog:[], workDays:[clockRec()], timeEntries:[] };
openTimeCorrectionModal('wd-1797000014000');
ok('Correct opens the dialog, in hours (8)', modal==='modal-time-correction' && String(els['tc-total'].value)==='8');
els['tc-total'].value='7.5'; els['tc-reason'].value='Left early';
saveTimeCorrection();
var w=DB.workDays[0];
ok('7.5 h saved as 450 min; office time recomputed', w.totalPaidMins===450 && w.officeMins===450 && w.corrected);
ok('original kept in the audit trail', w.corrections[0].original.totalPaidMins===480 && w.corrections[0].reason==='Left early');
ok('correction pushed to the cloud right away', pushed.indexOf(w.id)>=0);
els['tc-onsite'].value='9'; els['tc-reason'].value='x'; saveTimeCorrection();
ok('on site more than total is refused', /can’t be more than the total/.test(toasts.slice(-1)[0]) && w.totalPaidMins===450);
els['tc-onsite'].value='0';
perms={}; saveTimeCorrection();
ok('no time.correct permission → refused', /permission/.test(toasts.slice(-1)[0]));
perms={'time.correct':1}; DB.payrollLog=[{tech:'Isai Ramirez',ppStart:'2026-11-23',ppEnd:'2026-12-06'}];
els['tc-total'].value='6'; saveTimeCorrection();
ok('payroll-sealed day can’t be corrected', /sealed/.test(toasts.slice(-1)[0]) && w.totalPaidMins===450);

console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
