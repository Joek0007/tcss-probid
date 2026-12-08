// r340 — found in the overnight live test on staging (Test Tech, 12/04 12:09 AM):
//  B30 a tech's clock-out never reached the cloud (day-end only saved on the device); prod had 11 closed sessions
//      with no payroll record. B31 My Hours showed 673h for a clock left running (no cap). B32 lead techs had no
//      way to clock a teammate. B33 a tech's dashboard showed revenue + the quote pipeline.
process.env.TZ = 'America/New_York';
const fs = require('fs');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const reports = fs.readFileSync(__dirname + '/../js/reports.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) throw new Error('missing '+name); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r340 clock-out push, runaway readout, crew clock, dashboard perms ──');

// B30: every record written at day end is sent right away
var de = slice(field,'_doArriveBackActual');
ok('day end collects every record it writes', /var _dayEndRecs = \[\];/.test(de) && /_dayEndRecs\.push\(_rec\);/.test(de));
ok('day end sends each record to the cloud immediately', /_dayEndRecs\.forEach\(function\(r\)\{[^}]*_pushWorkDayToCloud\(r\)/.test(de));

// B30: catch-up for records stranded on a device
(async function(){
  global.DB = { workDays:[
    {id:'wd-s-a', techName:'Test Tech', date:'2026-11-05', totalPaidMins:87},
    {id:'wd-s-a-1', techName:'Test Tech', date:'2026-11-06', totalPaidMins:1353},
    {id:'wd-s-b', techName:'Test Tech', date:'2026-11-20', totalPaidMins:480},
    {id:'wd-x', techName:'Someone Else', date:'2026-11-20', totalPaidMins:480},
    {id:'wd-old', techName:'Test Tech', date:'2025-01-02', totalPaidMins:480} ] };
  global._currentUser = { full_name:'Test Tech' };
  global.dateStr = function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
  var sent=[], q={};
  global._sb = { from:function(t){ q.t=t; return { select:function(){ return { eq:function(k,v){ q.eq=[k,v]; return { gte:function(k2,v2){ q.gte=[k2,v2]; return Promise.resolve({ data:[{id:'wd-s-a'},{id:'wd-s-b'}] }); } }; } }; } }; } };
  global._pushWorkDayToCloud = async function(d){ sent.push(d.id); };
  var RealDate=Date; global.Date=class extends RealDate{ constructor(...a){ if(a.length) super(...a); else super('2026-12-04T00:15:00'); } };
  eval('global._flushUnsentWorkDays=async '+slice(field,'_flushUnsentWorkDays').replace(/^function \w+/,'function'));
  var n = await _flushUnsentWorkDays();
  global.Date=RealDate;
  ok('flush sends only own records missing from the cloud (the stranded Nov 6 one)', n===1 && sent.join()==='wd-s-a-1');
  ok('flush asks the cloud for this person\'s last 60 days only', q.t==='app_work_days' && q.eq[0]==='tech_name' && q.eq[1]==='Test Tech' && q.gte[1]==='2026-10-05');
  ok('flush is scheduled once per page from loadCurrentUserProfile', /window\._wdFlushScheduled = true;\s*setTimeout\(function\(\)\{ try \{ _flushUnsentWorkDays\(\); \} catch\(e\)\{\} \}, 20000\);/.test(auth));

  // B31: live readout capped + runaway warning
  global.DB = { workDays:[] }; global._currentUser={ full_name:'Test Tech' };
  global.getWeekDates=function(){ return { start:new Date('2026-11-30T00:00:00'), end:new Date('2026-12-06T00:00:00') }; };
  global.payrollCfg=function(){ return { autoStopHours:24, otWeeklyMins:2400 }; };
  global._clockState={ status:'traveling', homebaseStart:new Date('2026-11-05T22:33:24'), dayStart:new Date('2026-12-03T23:21:08'), lunchMins:0 };
  eval('global._clockHoursSummary='+slice(field,'_clockHoursSummary').replace(/^function \w+/,'function'));
  var s=_clockHoursSummary();
  ok('a clock running since Nov 5 shows 24h (the cap), not 673h', s.todayMins===1440 && s.weekMins===1440);
  ok('…and reports the runaway with its start', !!s.runaway && s.runaway.since.getDate()===5 && s.runaway.capMins===1440);
  global._clockState={ status:'onsite', homebaseStart:new Date(Date.now()-90*60000), lunchMins:0 };
  var s2=_clockHoursSummary();
  ok('a normal running shift is unchanged (no runaway)', !s2.runaway && Math.abs(s2.todayMins-90)<=1);
  ok('the strip says "running since … end your day and tell the office" instead of overtime', /Your clock has been running since/.test(field) && /if \(s\.runaway\) \{/.test(field));

  // B32: crew clock on the Time Clock page, by permission
  ok('Time Clock page has a Crew Clock card that opens Clock a Teammate', /id="field-team-clock-card"[\s\S]{0,600}onclick="openTeamClock\(\)"/.test(html));
  ok('the card shows only with time.clockteam', /field-team-clock-card'\);\s*if \(_tcc\) _tcc\.style\.display = \(typeof hasPermission==='function' && hasPermission\('time\.clockteam'\)\) \? '' : 'none';/.test(field));

  // B33: dashboard quote/revenue widgets need quote.view
  ok('Total Quotes, Revenue Won and Quote Pipeline are tagged quote.view', (html.match(/data-needs-perm="quote\.view"/g)||[]).length>=3 /* r439: + Follow-Ups Due */ && /data-needs-perm="quote\.view" onclick="goPage\('quotes'\)">\s*<div class="dash-stat-icon">💰/.test(html));
  ok('renderDash hides tagged widgets without the permission', /function renderDash\(\) \{\s*\/\/ r340[\s\S]{0,400}\[data-needs-perm\][\s\S]{0,200}hasPermission\(el\.getAttribute\('data-needs-perm'\)\)/.test(reports));

  // r342 — live 2026-12-04: toast said '0m travel' while the saved record held 4 min travel
  ok('Day complete message adds up the records actually written', /var _capTravel = _dayEndRecs\.reduce/.test(field) && /var _capTotal  = _dayEndRecs\.reduce/.test(field) && !/_split\.segments\.reduce\(function\(s,x\)\{ return s\+x\.travelMins/.test(field));
  console.log('  '+pass+' passed, '+fail+' failed');
  if (fail) process.exit(1);
})();
