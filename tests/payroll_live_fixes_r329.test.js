// r329 — found driving payroll live on staging (2026-12-03):
//  B17 a blank "Hours" on a time-off request saved 8 → a 4-day request paid ONE day and marked the rest unpaid
//      (approval treats hours as the total). Blank now = the full workdays. Name must be on the team.
//  manual-entry day records go to the cloud immediately (the full background save can take minutes)
//  rollover uses the in-app dialog (no native prompt)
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
console.log('── r329 live-test fixes ──');
Object.assign(global, P);
// staging config: Christmas Eve + Christmas are company holidays
const cfg = P.payrollCfg({ payroll:{ holidays:[{name:'Christmas Eve',month:12,day:24,paid:true},{name:'Christmas Day',month:12,day:25,paid:true}] } });
global.payrollCfg = function(){ return cfg; };

// ---- B17: submit with a blank Hours box ----
var els={}; global.document={ getElementById:function(id){ return els[id]||(els[id]={value:''}); } };
var toasts=[]; global.showToast=function(m,t){ toasts.push(t+':'+m); };
global.saveDB=function(){}; global.closeModal=function(){}; global.getTodayISO=function(){ return '2026-12-03'; };
global.loadTimesheets=function(){}; global.renderTimeOffTab=function(){};
global.DB={ team:[{name:'Lisa Lammonds'},{name:'Isai Ramirez'}], timeOffRequests:[], workDays:[] };
eval(slice(wt,'submitTimeOffRequest'));
function form(o){ els={}; Object.keys(o).forEach(function(k){ els[k]={value:o[k]}; }); }
form({'toff-name':'Lisa Lammonds','toff-type':'vacation','toff-start':'2026-12-21','toff-end':'2026-12-24','toff-hours':'','toff-note':'x'});
try { submitTimeOffRequest(); } catch(e){ /* side effects after save (notifications) aren't under test */ }
var r=DB.timeOffRequests[0];
ok('blank Hours saves as "full days" (null), not 8', !!r && r.hours===null);
var plan=planTimeOff(r, 22.2, cfg);
ok('approval plan: 12/24 (Christmas Eve holiday) skipped → 3 workdays', plan.workdays===3);
ok('22.2 h balance pays 8 + 8 + 6.2 h (was 8 h + 2 unpaid days)', plan.days[0].mins===480 && plan.days[1].mins===480 && plan.days[2].mins===372 && plan.days[2].partial);
eval(slice(wt,'_torHoursLabel'));
ok('pending card shows "24 hrs · 3 workdays" (was "8 hrs")', _torHoursLabel(r)==='24 hrs · 3 workdays');
ok('one-day request with 4 h still shows 4 hrs', _torHoursLabel({startDate:'2026-12-21',endDate:'2026-12-21',hours:4,type:'pto'})==='4 hrs');

form({'toff-name':'lisa lammonds','toff-type':'pto','toff-start':'2026-12-28','toff-end':'2026-12-28','toff-hours':'4'});
try { submitTimeOffRequest(); } catch(e){}
ok('name matched case-insensitively and saved with the team spelling', DB.timeOffRequests.length===2 && DB.timeOffRequests[1].techName==='Lisa Lammonds' && DB.timeOffRequests[1].hours===4);
form({'toff-name':'Lisa Lamonds','toff-type':'pto','toff-start':'2026-12-28','toff-end':'2026-12-28','toff-hours':''});
submitTimeOffRequest();
ok('a misspelled name is refused (payroll could never match it)', DB.timeOffRequests.length===2 && /isn’t on the team/.test(toasts.slice(-1)[0]));
form({'toff-name':'Lisa Lammonds','toff-type':'pto','toff-start':'2026-12-28','toff-end':'2026-12-27','toff-hours':''});
submitTimeOffRequest();
ok('end before start is refused', DB.timeOffRequests.length===2 && /before the start/.test(toasts.slice(-1)[0]));
form({'toff-name':'Lisa Lammonds','toff-type':'pto','toff-start':'2026-12-28','toff-end':'2026-12-28','toff-hours':'1'});
submitTimeOffRequest();
ok('under the minimum (setting, 2 h since r332) is refused', DB.timeOffRequests.length===2 && /Minimum 2 hours/.test(toasts.slice(-1)[0]));
ok('form hint says blank = full days', /Leave blank for full days/.test(html));

// ---- manual-entry record pushed right away ----
var pushed=[]; global._pushWorkDayToCloud=function(d){ pushed.push(d.id+':'+d.totalPaidMins); };
['_isClockEntry','_manualDayId','_rebuildDaySummary','_pushManualDay'].forEach(function(n){ eval('global.'+n+'='+slice(field,n).replace(/^function \w+/,'function')); });
global.DB={ workDays:[], timeEntries:[{id:'te-1',techName:'Isai Ramirez',date:'2026-11-24',entryType:'office',totalMins:60,isManual:true}] };
_rebuildDaySummary('Isai Ramirez','2026-11-24');
ok('new manual record pushed to the cloud immediately', pushed.indexOf('wd-IsaiRamirez-2026-11-24:60')>=0);
DB.timeEntries[0].totalMins=90; _rebuildDaySummary('Isai Ramirez','2026-11-24');
ok('changed manual record pushed immediately', pushed.indexOf('wd-IsaiRamirez-2026-11-24:90')>=0);
DB.timeEntries[0].deleted=true; _rebuildDaySummary('Isai Ramirez','2026-11-24');
ok('zeroed manual record pushed immediately', pushed.indexOf('wd-IsaiRamirez-2026-11-24:0')>=0);

// ---- rollover ----
ok('rollover uses the in-app dialog, not prompt()', /async function rolloverLeave/.test(wt) && !/prompt\('How many hours to roll over/.test(wt));

console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
