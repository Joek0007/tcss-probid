// r496: a person's own leave balance shows on the Time Clock page when the office switched it on; one builder for both places.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r496 leave balance on the Time Clock page ──');
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const F=R('js/field.js'), H=R('index.html');
ok('one builder _leaveBalanceHTML used by Timesheets and the Time Clock', (F.match(/_leaveBalanceHTML\(/g)||[]).length===3);
ok('Time Clock card has a place for it', /<div id="clk-leave" style="display:none"><\/div>/.test(H));
const rc=F.slice(F.indexOf('function _renderClockHours'), F.indexOf('\n}\n', F.indexOf('function _renderClockHours'))+2);
const fn=F.slice(F.indexOf('function _leaveBalanceHTML'), F.indexOf('async function loadTimesheets'));
const el={style:{},innerHTML:''};
const run=(team)=>{ el.style={}; el.innerHTML='';
  const f=new Function('document','DB','_currentUser','_clockHoursSummary','fmtMins','payrollCfg','leaveBalance','getLeaveBalanceDisplay','getTodayISO','dateStr',
    fn+rc+'; _renderClockHours(); return true;');
  f({getElementById:id=>id==='clk-leave'?el:(id==='clk-today-hrs'||id==='clk-week-hrs'?{}:null)},{team,workDays:[]},{full_name:'Tim'},()=>({todayMins:0,weekMins:0}),m=>m+'m',
    ()=>({vacTiers:[{years:1,days:5}],ptoWaitDays:90,dayHours:8}),(d,m,t)=>({raw:t==='vacation'?12.5:4,bank:t==='vacation'?40:20}),
    ()=>({vacAccrued:0,ptoAccrued:0}),()=>'2026-12-13',d=>'2026-12-13'); };
run([{name:'Tim',hireDate:'2020-01-01',showVacation:false,showPTO:false}]);
ok('hidden when the office has not switched it on', el.style.display==='none' && el.innerHTML==='');
run([{name:'Tim',hireDate:'2020-01-01',showVacation:true,showPTO:false}]);
ok('shown with vacation earned when switched on', el.style.display==='' && /My Time Off/.test(el.innerHTML) && /12.5 hrs earned/.test(el.innerHTML));
ok('PTO not shown when only vacation is on', !/4 hrs earned/.test(el.innerHTML));
console.log((fail?'❌':'✅')+' clock leave card: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
