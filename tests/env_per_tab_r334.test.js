// r334 — prod/staging is chosen PER TAB. Measured 2026-12-03: '?env=staging' was saved in browser-wide localStorage,
// and the update bar reloaded without '?env='. Tapping "Update available" in Joe's PROD tab brought it back as STAGING
// (staging PIN lock → email sign-in). Same origin = shared localStorage, so nothing env-related may live there.
const fs = require('fs');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const lock = fs.readFileSync(__dirname + '/../js/applock.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r334 prod/staging per tab ──');
eval(slice(auth,'_probidEnvResolve'));
var H='joek0007.github.io/tcss-probid/';
ok('plain address, fresh tab → PROD', _probidEnvResolve('', '', H)==='prod');
ok('?env=staging → staging', _probidEnvResolve('staging', '', H)==='staging');
ok('this tab chose staging, update bar dropped ?env → still staging', _probidEnvResolve('', 'staging', H)==='staging');
ok('?env=prod beats the tab memory', _probidEnvResolve('prod', 'staging', H)==='prod');
ok('a staging deploy (path contains "staging") → staging', _probidEnvResolve('', '', 'x.github.io/tcss-probid-staging/')==='staging');

// fake browser: two tabs, one shared localStorage
function makeTab(search, shared){
  var sess={}; return {
    location:{ search:search, hostname:'joek0007.github.io', pathname:'/tcss-probid/', hash:'' },
    sessionStorage:{ getItem:function(k){ return k in sess ? sess[k] : null; }, setItem:function(k,v){ sess[k]=String(v); }, removeItem:function(k){ delete sess[k]; } },
    localStorage:shared };
}
var store={}; var shared={ getItem:function(k){ return k in store ? store[k] : null; }, setItem:function(k,v){ store[k]=String(v); }, removeItem:function(k){ delete store[k]; } };
store.probid_env='staging';   // the leaked value found in Joe's browser
function runIn(tab, src, fn){ return new Function('location','sessionStorage','localStorage','URLSearchParams', src+'; return '+fn+'();')(tab.location, tab.sessionStorage, tab.localStorage, URLSearchParams); }
var stagingTab = makeTab('?env=staging', shared), prodTab = makeTab('', shared);
ok('staging tab → staging local store (_staging)', runIn(stagingTab, slice(core,'_probidEnvKeySuffix'), '_probidEnvKeySuffix')==='_staging');
ok('prod tab in the SAME browser (old leaked value present) → prod local store', runIn(prodTab, slice(core,'_probidEnvKeySuffix'), '_probidEnvKeySuffix')==='');
var env2 = runIn(prodTab, slice(auth,'_probidEnvResolve')+';'+slice(auth,'_probidEnv'), '_probidEnv');
ok('prod tab → prod backend, and the leaked browser-wide value is removed', env2==='prod' && store.probid_env===undefined);
stagingTab.location.search='?v=123';   // the update bar's reload
ok('staging tab after the update reload (no ?env) stays staging (backend + local store agree)',
   runIn(stagingTab, slice(auth,'_probidEnvResolve')+';'+slice(auth,'_probidEnv'), '_probidEnv')==='staging' &&
   runIn(stagingTab, slice(core,'_probidEnvKeySuffix'), '_probidEnvKeySuffix')==='_staging');

ok('head script remembers ?env per tab and removes the browser-wide copy', /sessionStorage\.setItem\('probid_env', q\)/.test(html) && /localStorage\.removeItem\('probid_env'\)/.test(html) && !/localStorage\.setItem\('probid_env'/.test(html));
ok('no code writes probid_env to localStorage any more', !/localStorage\.setItem\('probid_env'/.test(auth+core+html));
ok('update bar keeps the query (only v= changes)', /_q\.set\('v', String\(Date\.now\(\)\)\)/.test(html) && !/_auBase\(\) \+ '\?v=' \+ Date\.now\(\)/.test(html));
global.PROBID_ENV='staging'; eval(slice(lock,'_kActive')); var k1=_kActive(); global.PROBID_ENV='prod'; var k2=_kActive();
ok('lock idle clock is separate for staging and prod', k1==='probid_lastActive_staging' && k2==='probid_lastActive');
console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
