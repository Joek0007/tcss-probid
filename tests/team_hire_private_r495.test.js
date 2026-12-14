// r495: hire dates readable only by the office; others get only their own row; changes go through team_set_hire_date.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r495 team hire dates private ──');
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const C=R('js/core.js'), A=R('js/auth.js'), Q=R('js/quotes.js');
const cols=(C.match(/var TEAM_COLS = '([^']+)'/)||[])[1]||'';
ok('TEAM_COLS leaves out hire_date and rate', !cols.split(',').includes('hire_date') && !cols.split(',').includes('rate'));
const app=fs.readdirSync(path.join(__dirname,'..','js')).filter(f=>f.endsWith('.js')).map(f=>R('js/'+f)).join('\n');
ok('no app query selects hire_date from team except the old-database fallback', (app.match(/from\('team'\)\.select\('[^']*hire_date/g)||[]).length===1);
(async()=>{
  const thm=C.slice(C.indexOf('async function teamHireMap'), C.indexOf('async function teamSaveHire'));
  const can=C.slice(C.indexOf('function _canSeeHire'), C.indexOf('async function teamHireMap'));
  const f=new Function('_sb','hasPermission','_canViewPay', can+thm+'; return teamHireMap;');
  const m=await f({ rpc:async()=>({data:[{id:'t1',hire_date:'2020-01-01',show_vacation:true,show_pto:false}]}) }, ()=>false, ()=>false)();
  ok('hire map keeps hire date + visibility by id', m.t1 && m.t1.hire==='2020-01-01' && m.t1.sv===true && m.t1.sp===false);
  let directCalled=false;
  const m2=await f({ rpc:async()=>({error:{message:'x'}}), from:()=>{ directCalled=true; return {select:async()=>({data:[]})}; } }, ()=>false, ()=>false)();
  ok('without the database function, a non-office person reads nothing directly', JSON.stringify(m2)==='{}' && !directCalled);
  const tr=A.slice(A.indexOf('function _teamRow'), A.indexOf('function _inventoryRow'));
  ok('sign-in team push never sends hire_date', !/\bhire_date\s*:/.test(tr));
  const up=Q.slice(Q.indexOf('function _upsertTeamMember'), Q.indexOf('\n}\n', Q.indexOf('function _upsertTeamMember'))+2);
  const upsertBody=up.slice(up.indexOf(".upsert({"), up.indexOf('}).then'));
  ok('Settings team save never sends hire_date', upsertBody.length>20 && !/\bhire_date\s*:/.test(upsertBody));
  ok('a changed hire date goes through teamSaveHire', /String\(data\.hireDate\|\|''\) !== String\(data\._hireWas\|\|''\)/.test(up) && /teamSaveHire\(data\.id/.test(up));
  ok('office pull + field own-row pull use the hire map', /_hires\[String\(m\.id\)\]/.test(A) && /m\.hireDate = h\.hire; m\.showVacation = h\.sv; m\.showPTO = h\.sp/.test(A));
  const sp=path.join(__dirname,'..','migrations','r495-team-hire-dates-private.sql');
  if (!fs.existsSync(sp)) console.log('  · SQL file not shipped in the build (checked before delivery)'); else { const S=fs.readFileSync(sp,'utf8');
    ok('SQL closes hire_date + rate and adds the functions', /revoke select on public\.team/.test(S) && !/grant select \([^)]*\b(hire_date|rate)\b/.test(S) && /function public\.team_hire_dates/.test(S) && /function public\.team_set_hire_date/.test(S)); }
  console.log((fail?'❌':'✅')+' team hire private: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
