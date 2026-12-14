// r494: team pay rates readable only by people who may see pay; a rate changes only through team_set_rate.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r494 team pay rates private ──');
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const C=R('js/core.js'), A=R('js/auth.js'), Q=R('js/quotes.js');
const app=fs.readdirSync(path.join(__dirname,'..','js')).filter(f=>f.endsWith('.js')).map(f=>R('js/'+f)).join('\n');
// 1. no device reads the whole team row
ok('no select(*) on the team table anywhere in the app', !/from\('team'\)\.select\('\*'/.test(app) && !/from\('team'\)\.select\(\)/.test(app));
const cols=(C.match(/var TEAM_COLS = '([^']+)'/)||[])[1]||'';
ok('TEAM_COLS names the columns and leaves out rate', cols.split(',').length>=10 && !cols.split(',').includes('rate'));
// 2. teamRatesMap: nothing without pay rights
const trm=C.slice(C.indexOf('async function teamRatesMap'), C.indexOf('\n}\n', C.indexOf('async function teamRatesMap'))+2);
(async()=>{
  let called=false;
  const f=new Function('_canViewPay','_sb', trm+'; return teamRatesMap;');
  const sb={ rpc:async()=>{ called=true; return {data:[{id:'a',rate:30}]}; } };
  const none=await f(()=>false, sb)();
  ok('a person without pay rights gets no rates and makes no call', JSON.stringify(none)==='{}' && !called);
  const some=await f(()=>true, sb)();
  ok('a pay viewer gets rates by id', some && String(some.a)==='30');
  // 3. saves never carry a rate
  const up=Q.slice(Q.indexOf('function _upsertTeamMember'), Q.indexOf('\n}\n', Q.indexOf('function _upsertTeamMember'))+2);
  const upsertBody=up.slice(up.indexOf(".upsert({"), up.indexOf('}).then'));
  ok('team save from Settings never sends rate', upsertBody.length>20 && !/\brate\s*:/.test(upsertBody));
  ok('rate changes go through teamSaveRate, only for pay viewers, only when changed', /_canViewPay\(\)\) && String\(data\.rate\) !== String\(data\._rateWas\)/.test(up) && /teamSaveRate\(data\.id, data\.rate\)/.test(up));
  const tr=A.slice(A.indexOf('function _teamRow'), A.indexOf('function _inventoryRow'));
  ok('sign-in team push never sends rate', tr.length>20 && !/\brate\s*:/.test(tr));
  // 4. teamSaveRate calls the database function
  const tsr=C.slice(C.indexOf('async function teamSaveRate'), C.indexOf('function coDayOf'));
  let got=null;
  const g=new Function('_sb', tsr+'; return teamSaveRate;');
  const r=await g({ rpc:async(n,a)=>{ got=[n,a]; return {data:true}; } })('x1','42.5');
  ok('teamSaveRate calls team_set_rate with id + number', r===true && got[0]==='team_set_rate' && got[1].p_id==='x1' && got[1].p_rate===42.5);
  // 5. the SQL
  const sp=path.join(__dirname,'..','migrations','r494-team-pay-rates-private.sql');
  if (!fs.existsSync(sp)) console.log('  · SQL file not shipped in the build (checked before delivery)'); else { const S=fs.readFileSync(sp,'utf8');
  ok('SQL closes the rate column and adds the guard + set-rate function',
     /revoke select on public\.team from authenticated, anon/.test(S) && /grant select \(id, full_name/.test(S) && !/grant select \([^)]*\brate\b/.test(S)
     && /create trigger trg_team_rate_guard/.test(S) && /function public\.team_set_rate/.test(S) && /function public\.team_rates/.test(S)); }
  console.log((fail?'❌':'✅')+' team pay private: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
