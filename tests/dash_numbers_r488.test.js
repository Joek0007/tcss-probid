// r488: dashboard numbers checked against the real data (staging 12/13). (1) Clocked In counted finished day records
// (8 shown from eight 0-minute CI days of one person; live panel showed 1) — now the same rule as Field Activity.
// (2) Open work orders downloaded with .limit(3000), but the server caps a request at 1,000 rows — now paged.
// (3) The startup timeline keeps the first 10 + latest steps (a held lock logged one line per sign-in call).
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r488 dashboard numbers ──');
const R=fs.readFileSync(path.join(__dirname,'../js/reports.js'),'utf8'), A=fs.readFileSync(path.join(__dirname,'../js/auth.js'),'utf8');
const a=R.indexOf('function _dashClockStatus'), b=R.indexOf('function _renderDashFieldActivity');
const src=R.slice(a,b);
function run(ctx){
  const f=new Function('DB','getTodayISO','_dashLiveStatusFor','_liveSessionsFetchedAt', src+'; return {_dashClockStatus,_dashClockedInCount,_dashClockedInParts};');
  return f(ctx.DB, ()=> '2026-12-13', ctx.live||(()=>null), ctx.fetched||0);
}
const team=[{name:'Test Tech',role:'lead_tech'},{name:'Aron Smith',role:'helper_tech'},{name:'Dawn Brown',role:'manager'},{name:'Gone',role:'helper_tech',active:false}];
const ciDays=Array.from({length:8},(_,i)=>({date:'2026-12-13',techName:'Test Tech',totalPaidMins:0,events:[{type:'day_start'},{type:'clock_in'},{type:'clock_out'},{type:'return_office'},{type:'day_end'}]}));
let m=run({DB:{team,workDays:ciDays}});
ok('eight finished 0-minute days of one person → 0 clocked in (was 8)', m._dashClockedInCount()==='0 / 2');
m=run({DB:{team,workDays:ciDays}, live:(p)=>p.name==='Test Tech'?{key:'onsite'}:null, fetched:Date.now()});
ok('live session decides: Test Tech on site → 1 / 2', m._dashClockedInCount()==='1 / 2');
m=run({DB:{team,workDays:[{date:'2026-12-13',techName:'Aron Smith',totalPaidMins:0,events:[{type:'day_start'}],currentStatus:'traveling'}]}});
ok('before the live answer, an unfinished day counts (offline)', m._dashClockStatus(team[1],[{date:'2026-12-13',techName:'Aron Smith',totalPaidMins:0,events:[{type:'day_start'}],currentStatus:'traveling'}])==='traveling');
m=run({DB:{team,workDays:[{date:'2026-12-13',techName:'Aron Smith',totalPaidMins:0,events:[{type:'day_start'}]}]}, fetched:Date.now()});
ok('once the live answer is in, a day record alone is not "on the clock"', m._dashClockedInCount()==='0 / 2');
m=run({DB:{team,workDays:[]}, live:(p)=>p.name==='Dawn Brown'?{key:'onsite'}:null, fetched:1});
ok('office people on the clock show on their own line; tile = techs (r560)', m._dashClockedInCount()==='0 / 2' && m._dashClockedInParts().onOther===1);
ok('tile and panel use the same rule', /_dashClockedInPaint\(\);   \/\/ r488/.test(R) && /_fstat = function\(m\)\{ return _dashClockStatus\(m, todayDays\); \}/.test(R));
ok('panel refresh (live fetch) also refreshes the tile', /try \{ _dashClockedInPaint\(\); \} catch\(_e\)\{\}   \/\/ r560/.test(R));
ok('open WOs paged past the 1,000-row cap', /_sbSelectAll\(function\(\)\{ return _sb\.from\('work_orders'\)\.select\('\*'\)\.in\('status',_openWOIds\)\.order\('id'\); \}\)/.test(A) && !/in\('status',_openWOIds\)\.limit\(3000\)/.test(A));
// boot log cap
const bm=A.slice(A.indexOf('function _bootMark'), A.indexOf('\n', A.indexOf('function _bootMark')));
const w={__bootLog:[]}; const mark=new Function('window','performance', bm+'\n; return _bootMark;')(w,{now:()=>1});
for(let i=0;i<500;i++) mark('s'+i);
ok('startup timeline capped at 60, keeps the first 10 and the newest', w.__bootLog.length===60 && w.__bootLog[0].s==='s0' && w.__bootLog[9].s==='s9' && w.__bootLog[59].s==='s499');
console.log((fail?'❌':'✅')+' dashboard numbers: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
