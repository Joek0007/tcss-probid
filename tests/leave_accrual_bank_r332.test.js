// r332 — leave accrual per Joe 2026-12-03: "everything is accrual"; anniversary changes the rate from the next Jan 1
// (first anniversary: accrue from the anniversary); the year's bank; management may ADVANCE up to it with a warning;
// 2-hour minimum (a setting); full-time only (part-time list); cancel approved time off.
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(src.slice(i-6,i)==='async ') i-=6; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r332 leave accrual / bank / advance ──');
function cfg(o){ global.DB={ settings:{ payroll:Object.assign({}, o||{}) } }; return P.payrollCfg(); }
var c = cfg();
var vb = function(m,d,cc){ return P.leaveBalance([], m, 'vacation', d, cc||c); };

// first anniversary: accrue only from the anniversary to Dec 31 (Joe: Nov 1 → "6 hours or something")
var nov = {name:'Nov', hireDate:'2025-11-01'};
ok('first anniversary Nov 1: ~2 months at the 1-week rate by Dec 31 (≈6–8 h, not 40)', vb(nov,'2026-12-31').accrued>5 && vb(nov,'2026-12-31').accrued<9);
ok('…nothing before the anniversary (Oct 31 → 0 h)', vb(nov,'2026-10-31').accrued===0);
ok('…next year: 5 days accrue all year (40 h by Dec 31)', vb(nov,'2027-12-31').accrued===40);
var isai = {name:'Isai', hireDate:'2025-09-08'};
ok('Isai (1 yr on 9/8/2026): ≈12 h by 12/28, was 38.5 h', Math.abs(vb(isai,'2026-12-28').accrued-12.3)<0.2);

// jump years: the anniversary does NOT change the rate for the rest of that year
var j2 = {name:'J2', hireDate:'2024-11-01'};
ok('2-year anniversary Nov 1 2026: rest of 2026 stays at 1 week (40 h for the year)', vb(j2,'2026-12-31').accrued===40);
ok('…2027 bank is 2 weeks (80 h), accrued through the year (≈half by mid-June)', vb(j2,'2027-06-15').bank===80 && vb(j2,'2027-06-15').accrued>30 && vb(j2,'2027-06-15').accrued<45);
var j10 = {name:'J10', hireDate:'2016-08-01'};
ok('10-year anniversary Aug 2026: 2026 stays 2 weeks (80 h); 2027 bank 3 weeks (120 h)', vb(j10,'2026-12-31').accrued===80 && vb(j10,'2027-03-01').bank===120);

// bank + used + advance room
var used = [{id:'wd-toff-x-2027-03-02',techName:'J2',date:'2027-03-02',dayType:'vacation',totalPaidMins:2400,vacationMins:2400,approved:true}];
var b = P.leaveBalance(used, j2, 'vacation', '2027-03-15', c);
ok('advanced 40 h in March: earned ≈ 15 h, balance negative, bank left 40 h', b.raw<0 && b.bankLeft===40 && b.bank===80);

// PTO: accrues to 20 h, first year prorated from the 90-day mark
var pto = P.leaveBalance([], isai, 'pto', '2025-12-31', c);
ok('PTO first year prorated (90 days ended 12/7/2025 → 1.5 h)', pto.accrued===1.5);
ok('PTO next year accrues to 20 h', P.leaveBalance([], isai, 'pto', '2026-12-31', c).accrued===20);

// part-time: nothing
var cp = cfg({ partTime:['Isai'] });
ok('part-time person earns no vacation and no PTO', vb(isai,'2026-12-28',cp).accrued===0 && P.leaveBalance([],isai,'pto','2026-12-28',cp).accrued===0 && vb(isai,'2026-12-28',cp).partTime);

// minimum block is a setting (default 2 h)
ok('minimum request default 2 h', cfg().minLeaveHours===2 && cfg({minLeaveHours:4}).minLeaveHours===4);
ok('form minimum comes from the setting (no hard-coded 4 h)', /payrollCfg\(\)\.minLeaveHours/.test(slice(wt,'submitTimeOffRequest')) && !/hours < 4\)/.test(wt));

// approval: advance choice + record; cancel approved
var rt = slice(wt,'resolveTimeOff');
ok('approval offers "Advance … & approve" vs "unearned unpaid" when the bank has room', /_pyChoice\('Not earned yet'/.test(rt) && /key:'advance'/.test(rt) && /key:'unpaid'/.test(rt));
ok('advance is recorded with who + when (+ audit log)', /r\.advancedHrs=_advHrs; r\.advancedBy=_who; r\.advancedAt=/.test(rt) && /leave_advanced/.test(rt));
ok('cancel approved time off: reason required, paid days zeroed', /status==='cancelled'/.test(rt) && /status==='denied' \|\| status==='cancelled'/.test(rt));
eval(slice(auth,'_timeOffToRow')); eval(slice(auth,'_timeOffRowToObj'));
var back = _timeOffRowToObj(_timeOffToRow({id:'t',techName:'J2',type:'vacation',startDate:'2027-03-02',endDate:'2027-03-06',hours:null,status:'approved',advancedHrs:25,advancedBy:'Test Owner',advancedAt:'2027-03-01T12:00:00Z'}));
ok('advance survives the cloud round trip', back.advancedHrs===25 && back.advancedBy==='Test Owner' && !!back.advancedAt);

// end-to-end: approve with advance through the real resolveTimeOff
(async function(){
  global.DB = { settings:{payroll:{}}, team:[j2], workDays:[], timeOffRequests:[
    {id:'tor-a', techName:'J2', type:'vacation', startDate:'2027-03-01', endDate:'2027-03-05', hours:null, status:'pending'} ] };
  Object.assign(global, P);
  global.payrollCfg = function(){ return P.payrollCfg(); };
  global.hasPermission=function(){ return true; }; global._currentUser={full_name:'Test Owner'};
  global.getTodayISO=function(){ return '2027-02-20'; }; global.saveDB=function(){}; global.renderTimeOffTab=function(){};
  var toasts=[]; global.showToast=function(m){ toasts.push(m); }; global._pushWorkDayToCloud=function(){}; var audits=[]; global.auditLog=function(a,b,c2,d){ audits.push([a,d]); };
  global._sb=null; global.confirm=function(){ return true; };
  eval(slice(wt,'_torPlanLines')); global._torPlanLines=_torPlanLines;
  var asked=null; global._pyChoice=function(t,m,bt){ asked=m; return Promise.resolve('advance'); };
  eval(slice(wt,'_torRefresh')); global._torRefresh=_torRefresh;   // r333
eval(slice(wt,'resolveTimeOff'));
  await resolveTimeOff('tor-a','approved');
  var r=DB.timeOffRequests[0], recs=DB.workDays.filter(function(d){ return d.id.indexOf('wd-toff-tor-a-')===0; });
  ok('advance dialog warns "are you sure" and names the bank', /Are you sure you want to advance/.test(asked) && /this year's bank: 80 h/.test(asked));
  ok('advance approved: all 5 days paid 8 h (40 h) though only ≈12 h earned', recs.length===5 && recs.every(function(d){ return d.totalPaidMins===480 && d.dayType==='vacation'; }));
  ok('request records advanced hours + Test Owner', r.advancedHrs>25 && r.advancedBy==='Test Owner' && audits.some(function(a){ return a[0]==='leave_advanced'; }));
  // the other choice: unearned hours unpaid
  DB.workDays=[]; DB.timeOffRequests.push({id:'tor-b', techName:'J2', type:'vacation', startDate:'2027-03-01', endDate:'2027-03-05', hours:null, status:'pending'});
  global._pyChoice=function(){ return Promise.resolve('unpaid'); };
  await resolveTimeOff('tor-b','approved');
  var rb=DB.workDays.filter(function(d){ return d.id.indexOf('wd-toff-tor-b-')===0; });
  ok('"unearned unpaid": only the earned hours are paid, rest recorded unpaid, no advance', rb.some(function(d){ return d.dayType==='unpaid'; }) && !DB.timeOffRequests[1].advancedHrs);
  // cancel approved
  global._pyAskText=function(){ return Promise.resolve('Plans changed'); };
  await resolveTimeOff('tor-b','cancelled');
  ok('cancel approved: status cancelled, every paid day zeroed with an audit note', DB.timeOffRequests[1].status==='cancelled' && rb.every(function(d){ return (d.totalPaidMins||0)===0; }) && rb.filter(function(d){return d.corrections;}).every(function(d){ return d.corrections[0].reason==='Approved time off cancelled: Plans changed'; }));
  global._pyChoice=function(){ return Promise.resolve(null); };
  DB.timeOffRequests.push({id:'tor-c', techName:'J2', type:'vacation', startDate:'2027-03-01', endDate:'2027-03-02', hours:null, status:'pending'});
  await resolveTimeOff('tor-c','approved');
  ok('closing the advance dialog leaves the request pending, nothing written', DB.timeOffRequests[2].status==='pending' && !DB.workDays.some(function(d){ return d.id.indexOf('tor-c')>=0; }));
  console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
