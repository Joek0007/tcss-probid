// r337 — found live on staging 2026-12-03: after switching the pay period from two weeks to weekly, the Payroll card
// stopped showing "Processed" for days already processed (exact start/end match only) and would allow processing them
// again. The days themselves stayed sealed (date-range check). Also: an open team shift showed as a blank "0h 0m" row.
const fs = require('fs');
const py = fs.readFileSync(__dirname + '/../js/payroll.js', 'utf8');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r337 processed under another pay-period setting ──');
eval('global._pyProcessed='+slice(py,'_pyProcessed').replace(/^function \w+/,'function'));
global.DB={ payrollLog:[{tech:'Isai Ramirez',ppStart:'2026-11-23',ppEnd:'2026-12-06',processedBy:'Test Owner',processedAt:'2026-12-03T20:00:00Z',regMins:1440}] };
var ex=_pyProcessed('Isai Ramirez',{startStr:'2026-11-23',endStr:'2026-12-06'});
ok('exact period still found, not marked other', !!ex && !ex.other);
var wk=_pyProcessed('Isai Ramirez',{startStr:'2026-11-23',endStr:'2026-11-29'});
ok('weekly Nov 23–29 inside a processed two-week period counts as processed', !!wk && wk.other===true && wk.ppStart==='2026-11-23');
ok('weekly Nov 30–Dec 6 also inside it', !!_pyProcessed('Isai Ramirez',{startStr:'2026-11-30',endStr:'2026-12-06'}));
ok('next week Dec 7–13 not processed', _pyProcessed('Isai Ramirez',{startStr:'2026-12-07',endStr:'2026-12-13'})===null);
ok('another person not affected', _pyProcessed('Lisa Lammonds',{startStr:'2026-11-23',endStr:'2026-11-29'})===null);
ok('the log row itself is not modified', DB.payrollLog[0].other===undefined);
ok('card names the original period and skips the totals comparison for it', /as part of the pay period/.test(py) && /r\.processed\.other \? \[\] : _pyProcessedDrift/.test(py));
ok('Mark Processed refuses days already processed (same lookup)', /if \(_pyProcessed\(techName,p\)\)\{ showToast\(techName\+' is already processed/.test(py));
ok('open team shift row shows "on the clock" instead of a blank time', /on the clock<\/span>'/.test(field) && /_isOpenTeamEntry\(e\)\?e\.startTime/.test(field));
console.log('  '+pass+' passed, '+fail+' failed');
if (fail) process.exit(1);
