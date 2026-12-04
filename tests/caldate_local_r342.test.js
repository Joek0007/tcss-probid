// r342 — live 2026-12-04: a quote dated 2026-12-04 printed "December 3, 2026" on the customer proposal (valid-until a day
// early too), and a WO scheduled 12/04 printed "Dec 3". new Date('YYYY-MM-DD') is UTC midnight. Run with TZ=America/New_York.
const fs=require('fs');
const core=fs.readFileSync(__dirname+'/../js/core.js','utf8');
let pass=0, fail=0; function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
console.log('── r342 calendar dates read as local ──');
const i=core.indexOf('function calDate('); let d=0,j=core.indexOf('{',i); for(;j<core.length;j++){ if(core[j]==='{')d++; else if(core[j]==='}'&&--d===0)break; }
eval('global.calDate='+core.slice(i,j+1).replace(/^function calDate/,'function'));
const o={year:'numeric',month:'long',day:'numeric'};
ok('test runs in a US time zone (else it proves nothing)', new Date('2026-12-04').getDate()===3);
ok('2026-12-04 shows December 4, 2026', calDate('2026-12-04').toLocaleDateString('en-US',o)==='December 4, 2026');
ok('2027-01-03 valid-until shows January 3, 2027', calDate('2027-01-03').toLocaleDateString('en-US',o)==='January 3, 2027');
ok('full timestamps pass through unchanged', calDate('2026-12-04T17:14:34Z').getTime()===new Date('2026-12-04T17:14:34Z').getTime());
const q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'), wo=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
ok('proposal date + valid-until use calDate (no raw UTC parse left)', !/new Date\(q\.(dt|vu)\)\.toLocaleDateString/.test(q) && (q.match(/calDate\(q\.(dt|vu)\)/g)||[]).length>=5);
ok('expiry check uses the local day', /var vu\s+= calDate\(vuVal\)/.test(q));
ok('work order print dates use calDate', /function fmt\(d\)\{[^\n]*calDate\(d\)/.test(wo));
console.log('  '+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
