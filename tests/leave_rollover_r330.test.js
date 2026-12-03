// r330 — year-end roll over is a setting (Joe 2026-12-03): "Roll over PTO and Rollover Vacation should be a toggle
// setting in payroll. TCSS doesn't roll over PTO or vacation. It gets forfeited at the end of the year."
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const pay = fs.readFileSync(__dirname + '/../js/payroll.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r330 leave roll over toggles ──');
function cfgWith(o){ global.DB={ settings:{ payroll:Object.assign({}, o) } }; return P.payrollCfg(); }
var lisa = { name:'Lisa', hireDate:'2019-04-01' };   // 7 yrs → 10 vacation days = 80 h/yr
var days = [ {id:'wd-toff-a-2026-03-02', techName:'Lisa', date:'2026-03-02', dayType:'vacation', totalPaidMins:480, vacationMins:480, approved:true} ];

var c = cfgWith({});
ok('defaults: roll over OFF for vacation and PTO (TCSS forfeits)', c.rolloverVac===false && c.rolloverPto===false);
var end26 = P.leaveBalance(days, lisa, 'vacation', '2026-12-31', c);
var jan27 = P.leaveBalance(days, lisa, 'vacation', '2027-01-04', c);
ok('Dec 31 2026 balance = 80 earned − 8 used = 72 h', end26.balance===72);
ok('OFF: Jan 2027 starts at 0 (72 h forfeited), nothing carried', jan27.start===0 && jan27.carried===0 && jan27.balance<4);

// ON needs an anchor: a starting balance copied from ADP (here: 0 h as of Jan 1 2026)
var anchor = { Lisa:{ asOf:'2026-01-01', vacation:0, pto:0 } };
c = cfgWith({ rolloverVac:true });
ok('ON without a starting balance → nothing carried (prior use lives in ADP)', P.leaveBalance(days, lisa, 'vacation', '2027-01-04', c).carried===0);
c = cfgWith({ rolloverVac:true, leaveStart:anchor });
var e26 = P.leaveBalance(days, lisa, 'vacation', '2026-12-31', c).balance;
jan27 = P.leaveBalance(days, lisa, 'vacation', '2027-01-04', c);
ok('vacation ON: 2026 ending balance ('+e26+' h) carries into 2027', e26>70 && jan27.carried===e26 && jan27.start===e26);
var pto27 = P.leaveBalance(days, lisa, 'pto', '2027-01-04', c);
ok('…PTO stays OFF independently (not carried)', pto27.carried===0);

c = cfgWith({ rolloverPto:true, leaveStart:anchor });
var pend = P.leaveBalance([], lisa, 'pto', '2026-12-31', c).balance;
pto27 = P.leaveBalance([], lisa, 'pto', '2027-01-04', c);
ok('PTO ON: 2026 PTO ('+pend+' h) carries, not years before the anchor', pend>0 && pend<=20 && pto27.carried===pend);

// a starting balance entered for the current year wins (it already includes any carryover from ADP)
c = cfgWith({ rolloverVac:true, leaveStart:{ Lisa:{ asOf:'2027-01-01', vacation:10, pto:0 } } });
jan27 = P.leaveBalance(days, lisa, 'vacation', '2027-01-04', c);
ok('starting balance for this year takes precedence over carryover', jan27.start===10 && jan27.carried===0);

// two years of carryover chain; no hire date → no carry (nothing to compute from)
c = cfgWith({ rolloverVac:true, leaveStart:anchor });
var e27 = P.leaveBalance(days, lisa, 'vacation', '2027-12-31', c).balance;
var y28 = P.leaveBalance(days, lisa, 'vacation', '2028-01-03', c);
ok('ON: carry chains from the anchor year (2026 + 2027 → 2028 = '+e27+' h)', y28.carried===e27 && e27>e26);
ok('no hire date and no starting balance → nothing carried', P.leaveBalance([], {name:'X'}, 'vacation', '2027-01-04', c).carried===0);

// settings page has the toggles and saves them
ok('Settings has both toggles', /id="mts-rollvac"/.test(pay) && /id="mts-rollpto"/.test(pay));
ok('Settings save reads both toggles', /rolloverVac: ck\('mts-rollvac'/.test(pay) && /rolloverPto: ck\('mts-rollpto'/.test(pay));
// December notice no longer points to a screen that doesn't exist; once per year
var ye = slice(wt,'checkYearEndForfeiture');
ok('year-end notice points to Settings, not the missing "Timesheets → Year End"', /Settings → Time & Payroll → Year end/.test(ye) && !/Review in Timesheets → Year End/.test(ye));
ok('year-end notice shown once per year, and only for types that are forfeited', /probid_yearEndNotice_/.test(ye) && /!_c\.rolloverVac/.test(ye));

// B17 round trip: the cloud row → request mapper used to turn a blank hours back into 8 (r329 fix undone on the next sync)
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
eval(slice(auth,'_timeOffToRow')); eval(slice(auth,'_timeOffRowToObj'));
var req = { id:'tor-1', techName:'Lisa', type:'vacation', startDate:'2026-12-21', endDate:'2026-12-24', hours:null, status:'pending', submittedAt:'2026-12-03' };
var back = _timeOffRowToObj(_timeOffToRow(req));
ok('blank hours survive a cloud round trip (was turned into 8)', back.hours===null);
ok('a real hours value still round-trips', _timeOffRowToObj(_timeOffToRow(Object.assign({},req,{hours:4}))).hours===4);
const quotes = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
ok('labor report no longer assumes 8 h for a blank request', !/techPayMap\[n\]\.pto \+= \(r\.hours\|\|8\)/.test(quotes));

console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
