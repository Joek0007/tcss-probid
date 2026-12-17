// r507 — approving time off (Time Off tab or Mark as off) stops before writing pay into a processed / locked day (found live 12/17:
// the database refused the paid day silently, the request stayed approved with no pay and the screen said "8 h paid").
const fs=require('fs'), path=require('path'), R=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
const W=R('js/worktracking.js'), F=R('js/field.js');
console.log('sealed_day_timeoff_r507');
const i=W.indexOf('var _blocked = (_plan.days||[])'), k=W.indexOf("_plan.days.forEach(function(x){\n      var id='wd-toff-'");
ok('sealed / locked check runs before any paid day record is written', i>0 && k>i);
ok('sealed needs Unlock Processed Payroll, locked needs Edit Time Corrections', /st\.sealed && !\(typeof hasPermission==='function' && hasPermission\('payroll\.unlock'\)\)/.test(W) && /d\.dayLocked; \}\) && !\(typeof hasPermission==='function' && hasPermission\('time\.correct'\)\)/.test(W));
ok('blocked → request stays pending, nothing approved, says so', /r\.status='pending'; r\.resolvedAt=null; r\.resolvedBy=null;[\s\S]{0,200}var _bm = /.test(W) && /nothing was approved/.test(W) && /return \{ status:'pending', push:null, blocked:true \};/.test(W));
ok('Mark as off undoes quietly when blocked (the dialog already said why)', /if \(!\(res&&res\.blocked\)\) showToast\('Not saved/.test(F));
ok('Mark as off radio rows: circle beside its words', /name="cro-why"[^>]*style="width:18px;height:18px;min-width:18px;flex:0 0 18px;margin:0"/.test(F) && /justify-content:flex-start;text-align:left/.test(F));
ok('Time Off tab lists approved time off from the last 30 days with Cancel (Mark-as-off undo)', /Approved — last 30 days/.test(W) && /e < _today && e >= _since/.test(W));
ok('cancel refuses when a paid day is in a processed period without Unlock Processed Payroll', /_sealedDays\.length && !\(typeof hasPermission==='function' && hasPermission\('payroll\.unlock'\)\)/.test(W));
ok('r508: time-off day records never count as worked time on Exceptions (cancelled → row comes back)', /_crNameL\(w\.techName\)===nl && !w\.timeOffRequestId && String\(w\.id\|\|''\)\.indexOf\('wd-toff-'\)!==0; \}\)/.test(F));
ok('r508: time-off bell for someone without Timesheets → Time Clock My Time Off', /fallback:\{ page:'field', opener:F\('torOpenMineFromNotif'\)/.test(W) && /function torOpenMineFromNotif/.test(W));
ok('r508: a bell to a page the person can\'t open says so (no silent dead end)', /That opens a page you don/.test(W));
ok('r508: processed-period message has readable dates and one OK button', /noCancel:true/.test(W) && /_fd\(x\.date\)/.test(W) && /noCancel \? ''/.test(R('js/core.js')));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
