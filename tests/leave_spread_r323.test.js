// r323 — time off spread over its workdays, paid only up to the balance, the rest unpaid (Joe 2026-12-03);
// leave policy + starting balances from Settings (no hard-coded tiers).
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
(async function(){
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
const cfg = P.payrollCfg();
console.log('── r323 leave spread + balances ──');

// ── Balances (same numbers the old hard-coded formula gave) ──
ok('6-year employee: 10 days/yr → 73.8 h earned by Dec 3', P.leaveBalance([], {name:'Al',hireDate:'2020-03-01'}, 'vacation', '2026-12-03', cfg).balance===73.8);
ok('under 1 year: no vacation yet', P.leaveBalance([], {name:'B',hireDate:'2026-06-01'}, 'vacation', '2026-12-03', cfg).balance===0);
ok('10+ years: 15 days/yr tier', P.leaveBalance([], {name:'C',hireDate:'2010-01-01'}, 'vacation', '2026-12-03', cfg).balance===110.8);
ok('no hire date → 0 and flagged', P.leaveBalance([], {name:'D'}, 'vacation', '2026-12-03', cfg).hireMissing===true);
const used=[{id:'wd-toff-x-2026-06-01',techName:'Al',date:'2026-06-01',totalPaidMins:480,dayType:'vacation'},{id:'wd-toff-x-2026-06-02',techName:'Al',date:'2026-06-02',totalPaidMins:480,dayType:'vacation'}];
ok('paid vacation in the day records is subtracted (73.8 − 16)', P.leaveBalance(used, {name:'Al',hireDate:'2020-03-01'}, 'vacation', '2026-12-03', cfg).balance===57.8);
const cfgS=Object.assign({},cfg,{leaveStart:{Al:{asOf:'2026-11-23',vacation:12,pto:4}}});
ok('starting balance from ADP: 12 h on 11/23 + one two-week accrual (3.1) by 12/03 = 15.1', P.leaveBalance(used, {name:'Al',hireDate:'2020-03-01'}, 'vacation', '2026-12-03', cfgS).balance===15.1);
ok('… and nothing added inside the same two-week block', P.leaveBalance(used, {name:'Al',hireDate:'2020-03-01'}, 'vacation', '2026-11-25', cfgS).balance===12);
ok('… leave before the "as of" date is not subtracted again', P.leaveBalance(used, {name:'Al',hireDate:'2020-03-01'}, 'vacation', '2026-12-03', cfgS).used===0);
ok('tiers come from settings', P.leaveBalance([], {name:'Al',hireDate:'2020-03-01'}, 'vacation', '2026-12-03', Object.assign({},cfg,{vacTiers:[{years:1,days:20}]})).balance===147.7);

// ── Spreading a request ──
let p=P.planTimeOff({type:'vacation',startDate:'2026-12-07',endDate:'2026-12-10',hours:32}, 40, cfg);
ok('4 weekdays, enough balance → 8 h each, none unpaid', p.days.length===4 && p.days.every(d=>d.mins===480) && p.unpaidDays===0);
p=P.planTimeOff({type:'vacation',startDate:'2026-12-07',endDate:'2026-12-10',hours:32}, 24, cfg);
ok('Joe\'s example: 4 days granted, 24 h available → 3 paid days + 1 unpaid', p.days.filter(d=>d.mins===480).length===3 && p.days[3].mins===0 && p.unpaidDays===1 && p.paidMins===1440);
p=P.planTimeOff({type:'vacation',startDate:'2026-12-07',endDate:'2026-12-09',hours:24}, 20, cfg);
ok('20 h for 3 days → 8, 8, 4 (partial) — the short day counts as not fully paid', p.days.map(d=>d.mins).join()==='480,480,240' && p.days[2].partial && p.unpaidDays===1);
p=P.planTimeOff({type:'vacation',startDate:'2026-12-04',endDate:'2026-12-08',hours:40}, 80, cfg);
ok('weekend inside the range is skipped (Fri, Mon, Tue)', p.days.map(d=>d.date).join()==='2026-12-04,2026-12-07,2026-12-08');
p=P.planTimeOff({type:'vacation',startDate:'2026-12-21',endDate:'2026-12-28',hours:48}, 80, cfg);
ok('Christmas Eve + Christmas inside the range are holidays, not vacation', p.days.map(d=>d.date).join()==='2026-12-21,2026-12-22,2026-12-23,2026-12-28');
p=P.planTimeOff({type:'pto',startDate:'2026-12-07',endDate:'2026-12-07',hours:4}, 20, cfg);
ok('single half day keeps its 4 h', p.days.length===1 && p.days[0].mins===240 && p.unpaidDays===0);
p=P.planTimeOff({type:'unpaid',startDate:'2026-12-07',endDate:'2026-12-08',hours:16}, 99, cfg);
ok('an unpaid request pays nothing', p.paidMins===0 && p.unpaidDays===2);

// ── Approval writes one record per day, idempotent; denial zeroes them ──
var DB={team:[{name:'Dawn',hireDate:'2020-03-01'}],workDays:[],
  timeOffRequests:[{id:'tor-9',techName:'Dawn',type:'vacation',startDate:'2026-12-07',endDate:'2026-12-10',hours:32,status:'pending'}]};
DB.settings={payroll:{leaveStart:{Dawn:{asOf:'2026-12-03',vacation:24,pto:0}}}};
var _currentUser={full_name:'Joe'}, confirms=0;
global.confirm=function(){ confirms++; return true; }; global.prompt=function(){ return ''; };
function getTodayISO(){ return '2026-12-03'; } function saveDB(){} function renderTimeOffTab(){} function showToast(){} function hasPermission(){ return true; }
function _pushWorkDayToCloud(){}
global.DB=DB; Object.assign(global, P);
eval(slice(wt,'_torPlanLines')); global._torPlanLines=_torPlanLines;   // r331: approval dialog text
eval(slice(wt,'_torRefresh')); global._torRefresh=_torRefresh;   // r333
eval('async '+slice(wt,'resolveTimeOff'));
await resolveTimeOff('tor-9','approved');
var mine=DB.workDays.filter(d=>d.id.indexOf('wd-toff-tor-9-')===0);
ok('approve: 4 day records, 3 × 8 h vacation + 1 unpaid', mine.length===4 && mine.filter(d=>d.dayType==='vacation'&&d.totalPaidMins===480).length===3 && mine.filter(d=>d.dayType==='unpaid'&&d.totalPaidMins===0).length===1);
ok('approver was shown the unpaid day first', confirms===1);
await resolveTimeOff('tor-9','approved');
ok('approve again: still 4 records, still 24 h paid', DB.workDays.filter(d=>d.id.indexOf('wd-toff-tor-9-')===0).length===4 && DB.workDays.reduce((s,d)=>s+(d.totalPaidMins||0),0)===1440);
await resolveTimeOff('tor-9','denied');
ok('deny: all paid days back to 0 with audit', DB.workDays.reduce((s,d)=>s+(d.totalPaidMins||0),0)===0 && DB.workDays.filter(d=>d.corrections&&d.corrections.length).length===3);
DB.workDays=[{id:'wd-toff-tor-9',techName:'Dawn',date:'2026-12-07',totalPaidMins:1920,dayType:'vacation'}];
DB.timeOffRequests[0].status='pending'; confirms=0;
await resolveTimeOff('tor-9','approved');
ok('an older single r322 record is zeroed and replaced by per-day records', DB.workDays.find(d=>d.id==='wd-toff-tor-9').totalPaidMins===0 && DB.workDays.filter(d=>d.id.indexOf('wd-toff-tor-9-')===0).length===4);
ok('no hard-coded vacation tiers left in getLeaveBalance', !/yearsWorked>=10\?15/.test(slice(wt,'getLeaveBalance')));

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
})();
