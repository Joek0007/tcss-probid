// r485: settings are saved field by field — two people changing different fields of one section keep both.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r485 settings: field paths ──');
const A=fs.readFileSync(path.join(__dirname,'../js/auth.js'),'utf8');
function slice(src,name){ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
global.window=global; global.DB={ settings:{}, woSettings:null, msSettings:null };
let calls=[], fail202=false;
global._sb={ rpc:(fn,args)=>{ calls.push({fn,args}); if(fn==='merge_company_settings_paths'&&fail202) return Promise.resolve({error:{code:'PGRST202',message:'Could not find the function public.merge_company_settings_paths'}}); return Promise.resolve({error:null}); } };
eval(['_settingsSnapshot','_settingsDelta','_settingsRemoved','_isPlainObj','_settingsPaths'].map(n=>slice(A,n)).join(';')+';async '+slice(A,'_settingsMergePush'));
(async()=>{
  DB.settings={ payroll:{ timeZone:'', workdays:[1,2,3,4,5], otWeekly:40 }, dccBrand:{ cname:'DCC', qfrom:'' }, cname:'Co' };
  window.__settingsBaseline=_settingsSnapshot();
  DB.settings.payroll.timeZone='America/New_York';
  let p=_settingsPaths();
  ok('a field inside a section is sent on its own path', JSON.stringify(p.sets)==='[{"path":["payroll","timeZone"],"value":"America/New_York"}]');
  ok('other fields of that section are not sent (another device\'s change to workdays survives)', !JSON.stringify(p).includes('workdays') && !JSON.stringify(p).includes('otWeekly'));
  DB.settings.payroll.workdays=[1,2,3]; p=_settingsPaths();
  ok('a list is replaced whole at its own path', p.sets.some(s=>JSON.stringify(s.path)==='["payroll","workdays"]' && JSON.stringify(s.value)==='[1,2,3]'));
  delete DB.settings.dccBrand.qfrom; DB.settings.newKey={a:1}; p=_settingsPaths();
  ok('a removed field is a removed path', JSON.stringify(p.removes)==='[["dccBrand","qfrom"]]');
  ok('a new section is sent whole', p.sets.some(s=>JSON.stringify(s.path)==='["newKey"]'));
  window.__settingsBaseline=null; p=_settingsPaths();
  ok('no baseline → NOTHING sent (r676: an old copy must never overwrite newer settings)', p.held===true && p.removes.length===0 && p.sets.length===0);
  window.__settingsBaseline=_settingsSnapshot(); DB.settings.cname='Co2'; calls=[];
  await _settingsMergePush();
  ok('push uses merge_company_settings_paths', calls.length===1 && calls[0].fn==='merge_company_settings_paths');
  DB.settings.cname='Co3'; calls=[]; fail202=true; await _settingsMergePush();
  ok('falls back to the key merge when the database has no field function yet', calls.length===2 && calls[1].fn==='merge_company_settings' && calls[1].args.delta.cname==='Co3');
  calls=[]; fail202=false; await _settingsMergePush();
  ok('baseline moves after a successful save (nothing re-sent)', calls.length===0);
  console.log((fail?'❌':'✅')+' settings field paths: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
