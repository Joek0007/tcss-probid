// r322 — payroll correctness: weekly overtime (FLSA), duplicate shifts vs. real multi-shift days,
// settings-driven holidays (weekend observance + "work the day before and after" rule), local dates,
// idempotent time-off approval, a second shift no longer inheriting the first shift's lunch.
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
(async function(){
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
const ev=(...a)=>a.map(([t,ty])=>({type:ty,time:t}));
const cfg = Object.assign({}, P.PAYROLL_DEFAULTS);
const sum = (r)=>r.counted.reduce((s,d)=>s+(d.totalPaidMins||0),0);
console.log('── r322 payroll engine ──');

// ── Weekly overtime: 50 h then 30 h is 10 h OT (the old 80-h-per-period rule gave 0) ──
const per = P.payPeriodByOffset(0, cfg, '2026-11-25');                      // 11/23 – 12/06
ok('bi-weekly period from the 2025-01-06 anchor = 11/23–12/06', per.startStr==='2026-11-23' && per.endStr==='2026-12-06');
ok('weekly period option', P.payPeriodByOffset(0, Object.assign({},cfg,{periodFreq:'weekly'}), '2026-11-25').startStr==='2026-11-23' && P.payPeriodByOffset(0, Object.assign({},cfg,{periodFreq:'weekly'}), '2026-11-25').endStr==='2026-11-29');
let days=[]; ['23','24','25','26','27'].forEach((d,i)=>days.push({id:'wd-17900000000'+i+'0',techName:'Al',date:'2026-11-'+d,totalPaidMins:600,events:ev(['2026-11-'+d+'T12:00:00Z','day_start'])}));
['30'].forEach(d=>days.push({id:'wd-1790000000900',techName:'Al',date:'2026-11-'+d,totalPaidMins:1800,events:ev(['2026-11-'+d+'T12:00:00Z','day_start'])}));
let cfgNoHol = Object.assign({},cfg,{holidays:[{name:'x',type:'date',date:'1999-01-01'}]});
let r = P.computeTechPayroll(days,'Al',per,cfgNoHol,'2026-12-10');
ok('week 1: 50 h worked → 40 reg + 10 OT', r.weeks[0].regMins===2400 && r.weeks[0].otMins===600);
ok('week 2: 30 h worked → no OT', r.weeks[1].otMins===0 && r.weeks[1].regMins===1800);
ok('period OT = 10 h (not 0 as with 80 h/period)', r.totals.otMins===600);

// ── Paid leave does not count toward OT by default; optional setting counts it ──
let d2=[{id:'wd-1790000001000',techName:'Bo',date:'2026-11-23',totalPaidMins:2160,events:ev(['2026-11-23T12:00:00Z','day_start'])},
        {id:'wd-toff-tor-1',techName:'Bo',date:'2026-11-24',totalPaidMins:480,dayType:'vacation'}];
ok('36 h worked + 8 h vacation = 0 OT (federal baseline)', P.computeTechPayroll(d2,'Bo',per,cfgNoHol,'2026-12-10').weeks[0].otMins===0);
ok('… = 4 h OT when "leave counts toward OT" is on', P.computeTechPayroll(d2,'Bo',per,Object.assign({},cfgNoHol,{otCountsLeave:true}),'2026-12-10').weeks[0].otMins===240);

// ── Real multi-shift day vs. the same shift saved twice (prod data shapes, 2026-11) ──
const dawn=[
 {id:'wd-1793889790361',techName:'Dawn',date:'2026-11-05',totalPaidMins:116,events:ev(['2026-11-05T12:46:46Z','day_start'],['2026-11-05T14:43:10Z','day_end'])},
 {id:'wd-1793909132226',techName:'Dawn',date:'2026-11-05',totalPaidMins:236,events:ev(['2026-11-05T12:46:46Z','day_start'],['2026-11-05T14:43:10Z','day_end'],['2026-11-05T16:09:45Z','day_start'],['2026-11-05T20:05:31Z','day_end'])},
 {id:'wd-1793915914074',techName:'Dawn',date:'2026-11-05',totalPaidMins:112,events:ev(['2026-11-05T12:46:46Z','day_start'],['2026-11-05T14:43:10Z','day_end'],['2026-11-05T16:09:45Z','day_start'],['2026-11-05T20:05:31Z','day_end'],['2026-11-05T20:06:55Z','day_start'],['2026-11-05T21:58:33Z','day_end'])},
 {id:'wd-toff-1793287941133',techName:'Dawn',date:'2026-10-23',totalPaidMins:480,dayType:'vacation'},
 {id:'wd-toff-1793287951279',techName:'Dawn',date:'2026-10-23',totalPaidMins:480,dayType:'vacation'}];
let rd=P.payrollDays(dawn,'Dawn','2026-10-01','2026-11-30');
ok('Dawn 11/05: three real shifts all count (116+236+112)', sum(P.payrollDays(dawn,'Dawn','2026-11-05','2026-11-05'))===464);
ok('Dawn 10/23: vacation approved twice counts once (480)', sum(P.payrollDays(dawn,'Dawn','2026-10-23','2026-10-23'))===480 && rd.dupGroups.length===1 && rd.dupGroups[0].kind==='timeoff');
const lisa=[
 {id:'wd-1793999040404',techName:'Lisa',date:'2026-11-06',totalPaidMins:517,events:ev(['2026-11-06T12:27:06Z','day_start'],['2026-11-06T21:03:54Z','day_end'])},
 {id:'wd-1793999104238',techName:'Lisa',date:'2026-11-06',totalPaidMins:518,events:ev(['2026-11-06T12:27:06Z','day_start'],['2026-11-06T21:04:56Z','day_end'])},
 {id:'wd-1794259751280',techName:'Lisa',date:'2026-11-09',totalPaidMins:357,events:ev(['2026-11-09T14:40:19Z','day_start'],['2026-11-09T21:29:11Z','day_end'])},
 {id:'wd-1794259751978',techName:'Lisa',date:'2026-11-09',totalPaidMins:409,events:ev(['2026-11-09T14:40:19Z','day_start'],['2026-11-09T21:29:11Z','day_end'],['2026-11-09T21:29:09Z','day_end'])},
 {id:'wd-1793820328010',techName:'Lisa',date:'2026-11-04',totalPaidMins:367,events:ev(['2026-11-04T12:25:59Z','day_start'],['2026-11-04T19:25:27Z','day_end'])},
 {id:'wd-1793829574765',techName:'Lisa',date:'2026-11-04',totalPaidMins:102,events:ev(['2026-11-04T12:25:59Z','day_start'],['2026-11-04T19:25:27Z','day_end'],['2026-11-04T19:25:32Z','day_start'],['2026-11-04T21:59:34Z','day_end'])}];
let rl=P.payrollDays(lisa,'Lisa','2026-11-01','2026-11-30');
ok('Lisa 11/06 + 11/09: same shift saved twice → counted once, flagged (2 groups)', rl.dupGroups.filter(g=>g.kind==='shift').length===2);
ok('Lisa 11/04: two different shifts both count', sum(P.payrollDays(lisa,'Lisa','2026-11-04','2026-11-04'))===469);
ok('kept record = the first written', rl.dupGroups.find(g=>g.date==='2026-11-06').kept.id==='wd-1793999040404');
const joe=[
 {id:'wd-1794202028917',techName:'Joe',date:'2026-11-08',totalPaidMins:13,events:ev(['2026-11-09T04:47:13Z','day_start'])},
 {id:'wd-1794202029010',techName:'Joe',date:'2026-11-08',totalPaidMins:13,events:ev(['2026-11-09T04:47:13Z','day_start'])},
 {id:'wd-1794202028917-1',techName:'Joe',date:'2026-11-09',totalPaidMins:27,events:[]},
 {id:'wd-1794202029010-1',techName:'Joe',date:'2026-11-09',totalPaidMins:27,events:[]}];
ok('Joe: overnight shift saved twice → both halves counted once (13 + 27)', sum(P.payrollDays(joe,'Joe','2026-11-01','2026-11-30'))===40);
let resolved=lisa.map(d=>Object.assign({},d)); resolved.find(d=>d.id==='wd-1793999104238').totalPaidMins=0;
ok('after the office zeroes the extra copy, the group is resolved', P.payrollDays(resolved,'Lisa','2026-11-06','2026-11-06').dupGroups.length===0);
ok('manual-entry ids are never mistaken for duplicates', P.payrollDays([{id:'wd-JoeKucinski-2026-11-09',techName:'J',date:'2026-11-09',totalPaidMins:60},{id:'wd-JoeKucinski-2026-11-10',techName:'J',date:'2026-11-10',totalPaidMins:60}],'J','2026-11-01','2026-11-30').dupGroups.length===0);

// ── Holidays from settings, weekend observance ──
const h26=P.companyHolidays(2026,cfg), h27=P.companyHolidays(2027,cfg);
ok('2026 Independence Day (Sat) observed Fri 7/3', h26.find(h=>h.id==='h-independence').date==='2026-07-03');
ok('Good Friday 2026 = 4/3, Thanksgiving = 11/26, Memorial = 5/25', h26.find(h=>h.id==='h-goodfriday').date==='2026-04-03' && h26.find(h=>h.id==='h-thanksgiving').date==='2026-11-26' && h26.find(h=>h.id==='h-memorial').date==='2026-05-25');
ok('2027: Christmas (Sat) with Christmas Eve (Fri) → Christmas observed Thu 12/23, never stacked', h27.find(h=>h.id==='h-xmas').date==='2027-12-23' && h27.find(h=>h.id==='h-xmaseve').date==='2027-12-24');
ok('"not observed" weekend option drops a Saturday holiday', !P.companyHolidays(2026,Object.assign({},cfg,{holidayWeekend:'skip'})).some(h=>h.id==='h-independence'));
ok('an unpaid / unobserved row is honored', !P.companyHolidays(2026,Object.assign({},cfg,{holidays:[{id:'x',name:'X',type:'fixed',month:3,day:3,observed:false}]})).length);

// ── Holiday eligibility: nearest scheduled workday before AND after ──
const tg=h26.find(h=>h.id==='h-thanksgiving');   // Thu 11/26 → Wed 11/25 + Fri 11/27
const w=(n,dt,m,extra)=>Object.assign({id:'wd-'+(1795000000000+n),techName:'Al',date:dt,totalPaidMins:m,events:ev([dt+'T13:00:00Z','day_start'])},extra||{});
let e=P.holidayEligibility([w(1,'2026-11-25',480),w(2,'2026-11-27',480)],'Al',tg,cfg,'2026-12-01');
ok('worked Wed + Fri → 8 h Thanksgiving pay', e.status==='paid' && e.mins===480 && e.before==='2026-11-25' && e.after==='2026-11-27');
e=P.holidayEligibility([w(1,'2026-11-25',480)],'Al',tg,cfg,'2026-12-01');
ok('missed Fri → no pay, says which day', e.status==='ineligible' && e.missing.join()==='2026-11-27');
e=P.holidayEligibility([w(1,'2026-11-25',480),{id:'wd-toff-tor-9',techName:'Al',date:'2026-11-27',totalPaidMins:480,dayType:'vacation',approved:true}],'Al',tg,cfg,'2026-12-01');
ok('approved vacation on Fri counts as present (Joe 12/2)', e.status==='paid');
ok('… unless "PTO counts" is off', P.holidayEligibility([w(1,'2026-11-25',480),{id:'wd-toff-tor-9',techName:'Al',date:'2026-11-27',totalPaidMins:480,dayType:'vacation'}],'Al',tg,Object.assign({},cfg,{holidayPtoCounts:false}),'2026-12-01').status==='ineligible');
ok('before Fri has happened → pending, not paid yet', P.holidayEligibility([w(1,'2026-11-25',480)],'Al',tg,cfg,'2026-11-26').status==='pending');
ok('excluded person (test account) → no automatic pay', P.holidayEligibility([w(1,'2026-11-25',480),w(2,'2026-11-27',480)],'Al',tg,Object.assign({},cfg,{holidayExclude:['Al']}),'2026-12-01').status==='excluded');
ok('rule off → everyone eligible is paid', P.holidayEligibility([],'Al',tg,Object.assign({},cfg,{holidayRequireAdjacent:false}),'2026-12-01').status==='paid');
const xe=h26.find(h=>h.id==='h-xmaseve');       // Thu 12/24 → before Wed 12/23, after skips Fri 12/25 (holiday) + weekend → Mon 12/28
e=P.holidayEligibility([w(3,'2026-12-23',480),w(4,'2026-12-28',480)],'Al',xe,cfg,'2027-01-05');
ok('Christmas Eve: "after" skips Christmas + the weekend → Mon 12/28', e.status==='paid' && e.after==='2026-12-28');
let granted=[{id:'wd-hol-Al-2026-11-26',techName:'Al',date:'2026-11-26',dayType:'holiday',totalPaidMins:480,approvedBy:'Joe'}];
let pr=P.computeTechPayroll(granted,'Al',per,cfg,'2026-12-10');
ok('a granted holiday is paid once, never twice', pr.totals.holMins===480 && pr.holidays.find(h=>h.hol.id==='h-thanksgiving').elig.status==='granted');
let pr2=P.computeTechPayroll([w(1,'2026-11-25',480),w(2,'2026-11-27',480)],'Al',per,cfg,'2026-12-10');
ok('auto holiday lands in its workweek and is not overtime', pr2.weeks[0].holMins===480 && pr2.weeks[0].otMins===0);

// ── Local dates (UTC flipped them after 7 PM ET) ──
eval(slice(field,'dateStr'));
ok('dateStr(11:30 PM ET) is still today, not tomorrow', dateStr(new Date(2026,11,1,23,30))==='2026-12-01');
eval(slice(field,'formatDate'));
ok('formatDate("2026-11-09") is Mon Nov 9 in ET (was Sun Nov 8)', /Mon, Nov 9/.test(formatDate('2026-11-09')));
ok('no clock session date uses toISOString anymore', !/date:now\.toISOString\(\)\.split/.test(field));

// ── Second shift on the same day starts from zero (Lisa 11/04 lost 52 min) ──
eval(slice(wt,'_reconstructClockState'));
let st=_reconstructClockState([
  {event_type:'day_start',timestamp:'2026-11-04T12:25:59Z'},{event_type:'travel_start',timestamp:'2026-11-04T12:26:02Z'},{event_type:'clock_in',timestamp:'2026-11-04T12:26:04Z'},
  {event_type:'lunch_start',timestamp:'2026-11-04T18:33:25Z'},{event_type:'lunch_end',timestamp:'2026-11-04T19:25:03Z'},{event_type:'clock_out',timestamp:'2026-11-04T19:25:23Z'},
  {event_type:'day_end',timestamp:'2026-11-04T19:25:27Z'},
  {event_type:'day_start',timestamp:'2026-11-04T19:25:32Z'},{event_type:'travel_start',timestamp:'2026-11-04T19:25:34Z'},{event_type:'clock_in',timestamp:'2026-11-04T19:25:38Z'}]);
ok('restored second shift has no lunch from the first', st.lunchMins===0 && st.lunchCount===0 && st.status==='onsite');
ok('… and only its own punches', st.todayEvents.length===3 && st.todayEvents[0].type==='day_start');

// ── Approving time off twice keeps ONE record ──
var DB={team:[{name:'Dawn',hireDate:'2015-01-01'}],workDays:[],timeOffRequests:[{id:'tor-77',techName:'Dawn',type:'vacation',startDate:'2026-10-23',endDate:'2026-10-23',hours:8,status:'pending'}]};
var _currentUser={full_name:'Joe'}, _sb=null, pushed=0;
function getTodayISO(){ return '2026-10-29'; } function saveDB(){} function renderTimeOffTab(){} function showToast(){} function hasPermission(){ return true; }
function _pushWorkDayToCloud(){ pushed++; }
global.DB=DB; Object.assign(global, P);   // r323: approval spreads per day + checks the balance (js/payroll.js)
eval(slice(wt,'_torPlanLines')); global._torPlanLines=_torPlanLines;   // r331: approval dialog text
eval(slice(wt,'_torRefresh')); global._torRefresh=_torRefresh;   // r333
eval('async '+slice(wt,'resolveTimeOff'));
await resolveTimeOff('tor-77','approved'); await resolveTimeOff('tor-77','approved');
ok('approve twice → one 8 h record', DB.workDays.length===1 && DB.workDays[0].totalPaidMins===480 && DB.workDays[0].id==='wd-toff-tor-77-2026-10-23');
global.prompt=function(){ return ''; };
await resolveTimeOff('tor-77','denied');
ok('deny afterwards → 0 h with audit', DB.workDays[0].totalPaidMins===0 && DB.workDays[0].corrections.length===1);

// ── Clock end-of-day: one record per session, guarded against a double tap ──
ok('day record id comes from the clock session', /'wd-s-'\+String\(_clockState\.sessionId\)/.test(field));
ok('end-of-day re-entry guard present', /if \(_arriveBackBusy \|\| _clockState\.status==='out'\) return;/.test(field));
ok('same id replaces instead of pushing a second copy', /if \(_ix>=0\) DB\.workDays\[_ix\]=_rec; else DB\.workDays\.push\(_rec\);/.test(field));
ok('auto-stop cap + end-of-day reminder come from settings', /payrollCfg\(\)\.autoStopHours/.test(field) && /payrollCfg\(\)\.eodReminder/.test(field));
ok('no 80-hour (4800 min) overtime rule left in My Hours / summaries', !/Math\.min\(ppTotalPaid, 4800\)/.test(field) && !/totalWorked - 4800\); \/\/ 80hrs/.test(field));

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
})();
