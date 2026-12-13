// r484: every settings save sends only what THIS device changed (merge_company_settings) — an older browser's
// whole-settings write wiped the saved proposal file name on prod 2026-12-13 06:47Z.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r484 settings: merge only ──');
const A=fs.readFileSync(path.join(__dirname,'../js/auth.js'),'utf8'), W=fs.readFileSync(path.join(__dirname,'../js/worktracking.js'),'utf8');
function slice(src,name){ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
global.window = global; global.DB = { settings:{}, woSettings:null, msSettings:null };
const calls=[]; global._sb = { rpc:(fn,args)=>{ calls.push({fn,args}); return Promise.resolve({error:null}); }, from:()=>{ calls.push({fn:'upsert'}); return { upsert:()=>Promise.resolve({}) }; } };
eval(slice(A,'_settingsSnapshot')+';'+slice(A,'_settingsDelta')+';'+slice(A,'_settingsRemoved')+';'+slice(A,'_isPlainObj')+';'+slice(A,'_settingsPaths')+';'+'async '+slice(A,'_settingsMergePush')+';'+slice(W,'_pushSettingsToSupabase'));
global._settingsMerge = () => true; global._settingsSnapshot=_settingsSnapshot; global._settingsMergePush=_settingsMergePush;
(async()=>{
  // a stale device: its copy lacks proposalFileName; it changes one other setting
  DB.settings = { cname:'Co', sgSubject:'' }; window.__settingsBaseline = _settingsSnapshot();
  DB.settings.sgSubject = 'Hello';
  _pushSettingsToSupabase(); await new Promise(r=>setTimeout(r,10));
  ok('no whole-settings upsert', !calls.some(c=>c.fn==='upsert'));
  const c1 = calls.find(c=>c.fn==='merge_company_settings_paths');   // r485: field paths
  ok('sends only the changed key', c1 && JSON.stringify(c1.args.p_sets)==='[{"path":["sgSubject"],"value":"Hello"}]');
  ok('never sends a key it does not have (another browser\'s proposal file name survives)', c1 && !JSON.stringify(c1.args).includes('proposalFileName') && c1.args.p_removes.length===0);
  // nothing changed → nothing sent
  calls.length=0; _pushSettingsToSupabase(); await new Promise(r=>setTimeout(r,10));
  ok('nothing changed → nothing sent', calls.length===0);
  // a key really removed on this device → remove_keys
  calls.length=0; delete DB.settings.sgSubject; _pushSettingsToSupabase(); await new Promise(r=>setTimeout(r,10));
  const c2 = calls.find(c=>c.fn==='merge_company_settings_paths');
  ok('a removal on this device is sent as a removed path', c2 && JSON.stringify(c2.args.p_removes)==='[["sgSubject"]]');
  // no baseline (first pull failed) → never removes
  window.__settingsBaseline = null; ok('no baseline → no removals', _settingsRemoved().length===0);
  ok('Settings boxes refill when downloaded settings arrive while Settings is open (not over unsaved changes)', /page-settings[\s\S]{0,200}settingsDirtyGroups\(\)\.length\)\) loadSettings\(\)/.test(A));
  const H=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'), RC=fs.readFileSync(path.join(__dirname,'../js/recurring.js'),'utf8');
  ok('phone: MS invoice editor line table stacks per line (class + labels + CSS)', /class="mse-table" data-nofit/.test(RC) && (RC.match(/data-l="(Qty|Unit \$|Amount)"/g)||[]).length===3 && /#ms-edit-overlay \.mse-table tr\{display:grid/.test(H));
  ok('phone: Settings pictures never pass their box', /#page-settings img\{max-width:100%!important/.test(H));
  console.log((fail?'❌':'✅')+' settings merge only: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
