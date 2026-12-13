// r486: dashboard "Open WOs" counts by each status's own open flag (was a name blacklist: 471 shown, 41 open on prod
// 12/13); the second tile is "Jobs Underway" = open and not "not started", by flags, never by status name.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r486 dashboard WO tiles ──');
const R=fs.readFileSync(path.join(__dirname,'../js/reports.js'),'utf8'), H=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
ok('no status-name blacklist left in the dashboard', !/indexOf\('billed'\)|indexOf\('invoiced'\)|indexOf\('new'\)<0/.test(R));
// run the two filters on prod-like data
const defs={'NEW':{open:true,notStarted:true},'Scheduled':{open:true,notStarted:true},'Open- "In Progress"':{open:true},'Open -- Ready For Office-Review':{open:true},'Invoice Sent (By E-MAIL)':{open:false},'No Charge':{open:false},'BILLED':{open:false},'Void':{open:false}};
global._getWOStatusDef=s=>defs[s]||{open:true};
const wos=[].concat(Array(15).fill('NEW'),Array(7).fill('Scheduled'),Array(8).fill('Open- "In Progress"'),Array(10).fill('Open -- Ready For Office-Review'),Array(416).fill('Invoice Sent (By E-MAIL)'),Array(14).fill('No Charge'),Array(25).fill('BILLED'),Array(8).fill('Void')).map(s=>({status:s}));
const f1=R.slice(R.indexOf('var openWOs  = workOrders.filter('), R.indexOf('});', R.indexOf('var openWOs  = workOrders.filter('))+3);
const f2=R.slice(R.indexOf('var activeJobs = jobs.filter('), R.indexOf('});', R.indexOf('var activeJobs = jobs.filter('))+3);
const openWOs=(function(workOrders){ eval(f1); return openWOs; })(wos);
const jobs=wos.filter(w=>defs[w.status].open);
const activeJobs=(function(jobs){ eval(f2); return activeJobs; })(jobs);
ok('Open WOs = 40 on this sample (was 471 with the old rule)', openWOs.length===40);
ok('Jobs Underway = 18 (open, past Not started)', activeJobs.length===18);
ok('tile label says Jobs Underway', /id="ds-active-jobs">0<\/div>\s*<div class="dash-stat-lbl">Jobs Underway/.test(H));
console.log((fail?'❌':'✅')+' dashboard WO tiles: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
