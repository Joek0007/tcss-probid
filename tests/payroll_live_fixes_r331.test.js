// r331 — found driving r330 live on staging (2026-12-03):
//  the December year-end notice only ran on a password sign-in, never on a restored session (most days)
//  the approval dialog said "Approve with 1 day(s) unpaid?" when only 1.8 h of one day was unpaid
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r331 live-test fixes ──');
const cfg = P.payrollCfg({ payroll:{ holidays:[{name:'Christmas Eve',month:12,day:24,paid:true},{name:'Christmas Day',month:12,day:25,paid:true}] } });
global.payrollCfg = function(){ return cfg; };
eval(slice(wt,'_torPlanLines'));
var req = { startDate:'2026-12-21', endDate:'2026-12-24', hours:null, type:'vacation' };
var txt = _torPlanLines(req, P.planTimeOff(req, 22.2, cfg));
ok('partly covered day shows paid AND unpaid hours', /2026-12-23: 6\.2 h paid, 1\.8 h unpaid/.test(txt));
ok('summary asks about unpaid HOURS (1.8 h), not "1 day(s)"', /Approve with 1\.8 h unpaid\?/.test(txt) && !/day\(s\)/.test(txt));
txt = _torPlanLines(req, P.planTimeOff(req, 8, cfg));
ok('uncovered days show UNPAID (8 h); total 16 h unpaid', /2026-12-22: UNPAID \(8 h\)/.test(txt) && /Approve with 16 h unpaid\?/.test(txt));
var one = { startDate:'2026-12-21', endDate:'2026-12-21', hours:4, type:'pto' };
ok('a single 4 h request with 2 h balance → 2 h paid, 2 h unpaid', /2 h paid, 2 h unpaid/.test(_torPlanLines(one, P.planTimeOff(one, 2, cfg))));

var lp = slice(auth,'loadCurrentUserProfile');
ok('year-end notice scheduled from loadCurrentUserProfile (every start-up path)', /checkYearEndForfeiture\(\)/.test(lp) && /_yearEndNoticeScheduled/.test(lp));
ok('…and no longer only from the password sign-in', !/checkYearEndForfeiture\(\)/.test(slice(auth,'signIn')));

console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
