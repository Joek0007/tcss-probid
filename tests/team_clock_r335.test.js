// r335 — Clock Teammate, found live on staging 2026-12-03:
//  B23 team clock-out never rebuilt the payroll day record → All Timesheets showed 3 min, Payroll paid 0.
//  B24 "Currently Clocked In" ignored team clock-ins.
//  B25 an open team shift from before midnight could not be found / clocked out; minutes < 0 were set to 0.
//  B26 team clock in/out wrote into locked or processed days.
process.env.TZ = 'America/New_York';
const fs = require('fs');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) throw new Error('missing '+name); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
function load(src,names){ names.forEach(function(n){ var i=src.indexOf('function '+n+'('); var pre=(src.slice(Math.max(0,i-6),i)==='async ')?'async ':''; eval('global.'+n+'='+pre+slice(src,n).replace(/^function \w+/,'function')); }); }   // r413: keep async
console.log('── r335 Clock Teammate ──');

var TODAY='2026-12-04', NOW='00:20';
var RealDate=Date;
global.Date=class extends RealDate{ constructor(...a){ if(a.length) super(...a); else super('2026-12-04T00:20:00'); } static now(){ return new RealDate('2026-12-04T00:20:00').getTime(); } };
global.getTodayISO=function(){ return TODAY; };
var toasts=[]; global.showToast=function(m,t){ toasts.push(t+':'+m); };
global.saveDB=function(){}; global.loadTimesheets=function(){}; global.hasPermission=function(){ return true; };
global.escHtml=function(x){ return String(x); }; global.formatDate=function(x){ return x; };
global._currentUser={ full_name:'Test Owner', id:'u1' };
var pushedTE=[], pushedWD=[];
global._pushTimeEntryToSupabase=function(e){ pushedTE.push(e.id); };
global._pushWorkDayToCloud=function(d){ pushedWD.push(d.id+':'+d.totalPaidMins); };
var els={ 'tc-team-tech':{value:'Marcus Pineda'}, 'tc-team-job':{value:'office', style:{}, innerHTML:''}, 'tc-team-state':{innerHTML:''}, 'tc-team-actions':{innerHTML:''} };   // r412: a work order (here Office / Shop) is now required
global._tcPeople=[]; global._tcFillJobs=function(){};
global.document={ getElementById:function(id){ return els[id]||null; } };
load(field,['_tcNowHHMM','_tcHHMMtoMins','_tcYesterdayISO','_isOpenTeamEntry','_openTeamShifts','_findOpenTeamShift','_renderTeamClockState',
  '_tcLoginIdFor','teamClockIn','teamClockOut','_teamClockSplit','_isClockEntry','_manualDayId','_rebuildDaySummary','_pushManualDay']);
global._dayEditBlockMsg=function(){ return null; };

// split math
var sp=_teamClockSplit('21:56','00:20',true);
ok('overnight split: 21:56→midnight = 124 min on the first day, 00:00→00:20 = 20 min on the next', sp.firstMins===124 && sp.secondMins===20 && sp.firstEnd==='23:59');
var sd=_teamClockSplit('21:52','21:55',false);
ok('same-day: 21:52→21:55 = 3 min', sd.firstMins===3 && sd.secondMins===0 && sd.firstEnd==='21:55');

// B25 + B23: an open shift from yesterday is found, split at midnight, and BOTH days reach payroll
global.DB={ workDays:[], timeEntries:[
  {id:'te-a',techName:'Marcus Pineda',date:'2026-12-03',entryType:'work',startTime:'21:52',endTime:'21:55',totalMins:3,isManual:true,addedBy:'Test Owner'},
  {id:'te-b',techName:'Marcus Pineda',date:'2026-12-03',entryType:'work',startTime:'21:56',endTime:'',totalMins:0,isManual:true,addedBy:'Test Owner'} ] };
ok('open team shift from yesterday is found after midnight (was today-only)', (_findOpenTeamShift('Marcus Pineda')||{}).id==='te-b');
ok('a clock-in is refused while yesterday’s shift is still open', (teamClockIn(), DB.timeEntries.length===2 && /already clocked in/.test(toasts.slice(-1)[0])));
teamClockOut();
var b=DB.timeEntries.find(e=>e.id==='te-b'), b2=DB.timeEntries.find(e=>e.id==='te-b-2');
ok('first part closed at 23:59 with 124 min', b.endTime==='23:59' && b.totalMins===124);
ok('second part 00:00→00:20 on 12/04, 20 min', !!b2 && b2.date===TODAY && b2.startTime==='00:00' && b2.endTime===NOW && b2.totalMins===20);
var w3=DB.workDays.find(d=>d.id==='wd-MarcusPineda-2026-12-03'), w4=DB.workDays.find(d=>d.id==='wd-MarcusPineda-2026-12-04');
ok('B23: 12/03 payroll day record = 3 + 124 = 127 min (was none → Payroll paid 0)', !!w3 && w3.totalPaidMins===127);
ok('12/04 payroll day record = 20 min', !!w4 && w4.totalPaidMins===20);
ok('both entries and both day records pushed to the cloud now', pushedTE.indexOf('te-b')>=0 && pushedTE.indexOf('te-b-2')>=0 && pushedWD.indexOf('wd-MarcusPineda-2026-12-03:127')>=0 && pushedWD.indexOf('wd-MarcusPineda-2026-12-04:20')>=0);
ok('no open shift left', !_findOpenTeamShift('Marcus Pineda'));

// B26: locked / sealed days are refused
global._dayEditBlockMsg=function(t,d){ return d==='2026-12-03' ? 'That day is locked.' : null; };
DB.timeEntries.push({id:'te-c',techName:'Isai Ramirez',date:'2026-12-03',entryType:'work',startTime:'22:00',endTime:'',isManual:true,addedBy:'Test Owner'});
els['tc-team-tech'].value='Isai Ramirez';
teamClockOut();
ok('B26: clock-out refused when either date is locked; nothing written', /locked/.test(toasts.slice(-1)[0]) && !DB.timeEntries.find(e=>e.id==='te-c').endTime && !DB.timeEntries.find(e=>e.id==='te-c-2'));
global._dayEditBlockMsg=function(t,d){ return d===TODAY ? 'That day is locked.' : null; };
els['tc-team-tech'].value='Victoria Davis';
var n=DB.timeEntries.length; teamClockIn();
ok('B26: clock-in refused on a locked day', DB.timeEntries.length===n && /locked/.test(toasts.slice(-1)[0]));

// B24: live panel lists team clock-ins
ok('B24: open team shifts listed (today or yesterday)', _openTeamShifts().map(e=>e.id).join()==='te-c');
ok('B24: live panel adds team clock-ins with their own label', /_openTeamShifts\(\)\.forEach/.test(wt) && /team_clock:'⏱ On the clock'/.test(wt));

// r336: loadTimesheets no longer paints a placeholder over the panel renderLiveActivity() just drew
ok('r336: no placeholder overwrite of the live panel in loadTimesheets', !/Live status syncs from Supabase/.test(field) && /renderLiveActivity\(\);/.test(field));
load(wt,['_wtHHMM12']);
ok('r336: team clock time shown 12-hour (21:56 → 9:56 PM, 00:05 → 12:05 AM)', _wtHHMM12('21:56')==='9:56 PM' && _wtHHMM12('00:05')==='12:05 AM' && _wtHHMM12('12:30')==='12:30 PM');
console.log('  '+pass+' passed, '+fail+' failed');
global.Date=RealDate;
if (fail) process.exit(1);
