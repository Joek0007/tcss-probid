// r324 — fixes found while driving the payroll build live on staging (2026-12-03):
//  (1) Time Clock "My Hours → Today" counted only ONE record (a second shift vanished from the total);
//  (2) the new payroll actions used the browser's native confirm()/prompt(), which freeze the page;
//  (3) approved time off had to be "approved & locked" a second time before payroll could be processed.
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
const pay = fs.readFileSync(__dirname + '/../js/payroll.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r324 live-test fixes ──');

// (1) two shifts today both count; a running third shift is added on top
global.DB = { workDays: [
  {id:'wd-s-aaa', techName:'Test Owner', date:'2026-12-03', totalPaidMins:60, events:[{type:'day_start',time:'2026-12-03T12:00:00Z'},{type:'day_end',time:'2026-12-03T13:00:00Z'}]},
  {id:'wd-s-bbb', techName:'Test Owner', date:'2026-12-03', totalPaidMins:30, events:[{type:'day_start',time:'2026-12-03T14:00:00Z'},{type:'day_end',time:'2026-12-03T14:30:00Z'}]},
  {id:'wd-s-ccc', techName:'Test Owner', date:'2026-12-01', totalPaidMins:480, events:[{type:'day_start',time:'2026-12-01T12:00:00Z'}]} ] };
Object.assign(global, P);
global._currentUser = { full_name:'Test Owner' };
global._clockState = { status:'out' };
eval(slice(field,'dateStr')); eval(slice(field,'getWeekDates'));
global.dateStr=dateStr; global.getWeekDates=getWeekDates;
const RealDate = Date;
global.Date = class extends RealDate { constructor(...a){ if(!a.length) return new RealDate('2026-12-03T20:00:00Z'); return new RealDate(...a); } static now(){ return new RealDate('2026-12-03T20:00:00Z').getTime(); } };
eval(slice(field,'_clockHoursSummary'));
var s = _clockHoursSummary();
ok('Today = both shifts (60 + 30 = 90 min), was 60', s.todayMins===90);
ok('This week = Mon 480 + today 90', s.weekMins===570);
global._clockState = { status:'at_office', homebaseStart:new RealDate('2026-12-03T19:30:00Z'), lunchMins:0 };
s = _clockHoursSummary();
ok('while clocked in: saved shifts + the running one (90 + 30)', s.todayMins===120);
global.Date = RealDate;

// (r325 / B6) Timesheets → My Hours "Today" card shows EVERY shift today, not just the first
(function(){
  var i = field.indexOf('var todayDays = myDays.filter');
  var j = field.indexOf('} else {', i);
  var body = field.slice(i, j);
  var todayEl = { innerHTML:'' }, today='2026-12-03', myName='Test Owner';
  var myDays = global.DB.workDays.slice().concat([
    {id:'wd-s-dup', techName:'Test Owner', date:'2026-12-03', totalPaidMins:30, events:[{type:'day_start',time:'2026-12-03T14:00:00Z'},{type:'day_end',time:'2026-12-03T14:30:00Z'}]} ]);
  var cards = [];
  var renderDaySummaryCard = function(d){ cards.push(d.id); return '[card '+d.id+']'; };
  var fmtMins = function(m){ return m+'m'; };
  eval(body+'}');
  ok('Today card renders both shifts (was only the first)', cards.length===2 && cards.indexOf('wd-s-aaa')>=0);
  ok('a duplicate save of the same shift is shown once', cards.filter(function(c){return c==='wd-s-bbb'||c==='wd-s-dup';}).length===1);
  ok('Today header totals 90 min across 2 shifts', /2 shifts today · 90m total paid/.test(todayEl.innerHTML));
  ok('clocked-in banner also shows earlier shifts today', /earlier shift\(s\) today/.test(field));
})();

// (2) no native browser dialogs in the payroll actions or time-off approval
ok('payroll.js has no native confirm()/prompt() calls', !/[^.\w]confirm\(|[^.\w_]prompt\(/.test(pay.replace(/window\.confirm\(msg\)/,'').replace(/^\s*\/\/.*$/mg,'')));
ok('time-off approval uses the in-app confirm', /await showConfirm\(_msg/.test(slice(wt,'resolveTimeOff')));
ok('deny reason uses the in-app text box', /await _pyAskText\('Deny time off'/.test(slice(wt,'resolveTimeOff')));

// (3) approved leave is not "unlocked"
ok('approved vacation/PTO/holiday records do not need approve & lock', /!\(d\.approved && \(d\.dayType==='vacation'\|\|d\.dayType==='pto'\|\|d\.dayType==='holiday'\)\)/.test(pay));
ok('clock OT note uses the settings threshold', /payrollCfg\(\)\.otWeeklyMins : 2400;   \/\/ r324/.test(field));

// (4) All-Employees summary counted only on-site + travel from day records — office staff showed 0 h, vacation 0
(function(){
  var core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
  global.escHtml = function(x){ return String(x); };
  eval(slice(field,'fmtMins')); global.fmtMins=fmtMins;
  global._isClockEntry = function(){ return false; };
  global.DB = { team:[{name:'Larry',rate:32},{name:'Dawn',rate:20}], workDays:[
    {id:'wd-1797000001000',techName:'Larry',date:'2026-11-09',totalPaidMins:570,officeMins:570,onsiteMins:0,travelMins:0,events:[{type:'day_start',time:'2026-11-09T12:00:00Z'}]},
    {id:'wd-1797000002000',techName:'Larry',date:'2026-11-10',totalPaidMins:570,officeMins:570,onsiteMins:0,travelMins:0,events:[{type:'day_start',time:'2026-11-10T12:00:00Z'}]},
    {id:'wd-1797000003000',techName:'Larry',date:'2026-11-11',totalPaidMins:570,officeMins:570,onsiteMins:0,travelMins:0,events:[{type:'day_start',time:'2026-11-11T12:00:00Z'}]},
    {id:'wd-1797000004000',techName:'Larry',date:'2026-11-12',totalPaidMins:570,officeMins:570,onsiteMins:0,travelMins:0,events:[{type:'day_start',time:'2026-11-12T12:00:00Z'}]},
    {id:'wd-1797000005000',techName:'Larry',date:'2026-11-13',totalPaidMins:570,officeMins:300,onsiteMins:200,travelMins:70,events:[{type:'day_start',time:'2026-11-13T12:00:00Z'}]},
    {id:'wd-toff-x-2026-11-13',techName:'Dawn',date:'2026-11-13',totalPaidMins:480,dayType:'vacation',approved:true}]};
  global.payrollCfg = function(){ return P.payrollCfg(); };
  eval(slice(field,'_manualDayId')); global._manualDayId=_manualDayId;   // r328: summary uses it
  eval(slice(field,'_renderAllEmployeesSummary'));
  var el={innerHTML:''}; _renderAllEmployeesSummary(el, [], DB.workDays, '2026-11-09', '2026-11-22', '');
  var rowL = el.innerHTML.slice(el.innerHTML.indexOf('>Larry<')), rowD = el.innerHTML.slice(el.innerHTML.indexOf('>Dawn<'));
  ok('Larry: office time counts → 47h 30m worked (was 4h 30m)', /47h 30m/.test(rowL.slice(0,600)));
  ok('Larry: 7h 30m overtime in the summary, matching Payroll', /7h 30m/.test(rowL.slice(0,900)));
  ok('Dawn: approved vacation shows as leave (8h)', /8h 0m/.test(rowD.slice(0,900)));
})();

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
