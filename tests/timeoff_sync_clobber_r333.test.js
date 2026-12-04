// r333 — measured on staging 2026-12-03: a cancellation saved to the DB was overwritten 4 minutes later by the
// background full save re-upserting EVERY time-off request from a stale page copy (status back to "approved").
// Fix: time_off_requests joins the changed-only model (like work days, r76); the pull keeps a locally-changed request;
// resolveTimeOff always acts on the CURRENT object after a dialog (a pull can replace the list meanwhile).
process.env.TZ = 'America/New_York';
const fs = require('fs');
const P = require(__dirname + '/../js/payroll.js');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(src.slice(i-6,i)==='async ') i-=6; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
function sliceVar(src,name){ var i=src.indexOf('var '+name+' ='); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+2); }
console.log('── r333 time-off sync: changed-only, no stale clobber ──');

// --- the changed-only helpers, as the app has them
eval(sliceVar(auth,'_officeSnap')); eval(sliceVar(auth,'_CHILD_HASH_KEYS'));
['_childHash','_officeHashFor','_officeMarkSynced','_officeDirty','_timeOffToRow','_timeOffRowToObj'].forEach(function(n){ eval('global.'+n+'='+slice(auth,n).replace(/^function \w+/,'function')); });
global._officeSnap=_officeSnap; global._CHILD_HASH_KEYS=_CHILD_HASH_KEYS; global._woHash=function(){return '';}; global._recHash=function(r){ return JSON.stringify(r); };
ok('time_off_requests is in the changed-only snapshot', !!_officeSnap.time_off_requests && Array.isArray(_CHILD_HASH_KEYS.time_off_requests));

var cloudRow = _timeOffToRow({id:'tor-i',techName:'Isai',type:'vacation',startDate:'2026-12-28',endDate:'2026-12-29',hours:null,status:'cancelled',denyReason:'Cancelled: mistake'});
var staleLocal = {id:'tor-i',techName:'Isai',type:'vacation',startDate:'2026-12-28',endDate:'2026-12-29',hours:null,status:'approved',denyReason:''};
// the stale page pulled 'approved' long ago → that is its baseline; nothing changed locally since
_officeMarkSynced('time_off_requests', staleLocal);
ok('an UNCHANGED stale copy is not pushed (was: every request re-upserted → cancellation reverted)', _officeDirty('time_off_requests', staleLocal)===false);
staleLocal.status='denied'; staleLocal.denyReason='x';
ok('a real local change IS pushed', _officeDirty('time_off_requests', staleLocal)===true);
var back=_timeOffRowToObj(cloudRow); _officeMarkSynced('time_off_requests', back);
ok('a cloud-pulled request round-trips to the same hash (no permanent-dirty churn)', _officeDirty('time_off_requests', _timeOffRowToObj(cloudRow))===false);

// push loop + pull merge wiring
var pushSeg = auth.slice(auth.indexOf("// time_off_requests — per-row upsert + tombstone"), auth.indexOf("// item_serials — per-row upsert"));
ok('push loop skips unchanged rows and waits for the first pull', /_officeSnapReady\) continue/.test(pushSeg) && /_officeDirty\('time_off_requests', _tor\)\) continue/.test(pushSeg) && /_officeMarkSynced\('time_off_requests', _tor\)/.test(pushSeg));
var pullSeg = auth.slice(auth.indexOf("// time_off_requests — per-row pull"), auth.indexOf("} catch(e) { errors.push('time_off_requests: '"));
ok('pull keeps a locally-changed request and baselines the rest', /_officeDirty\('time_off_requests', loc\)\) return loc/.test(pullSeg) && /_officeMarkSynced\('time_off_requests', t\)/.test(pullSeg));
ok('the direct upserts (submit + approve/deny/cancel) baseline on success', (wt.match(/_officeMarkSynced\('time_off_requests'/g)||[]).length===2);

// --- the measured sequence: a pull replaces the list WHILE the cancel dialog is open
(async function(){
  Object.assign(global, P);
  global.hasPermission=function(){ return true; }; global._currentUser={full_name:'Test Owner'};
  global.getTodayISO=function(){ return '2026-12-03'; }; global.saveDB=function(){}; global.renderTimeOffTab=function(){};
  global.showToast=function(){}; global._pushWorkDayToCloud=function(){}; global.auditLog=function(){}; global._sb=null;
  eval(slice(wt,'_torPlanLines')); global._torPlanLines=_torPlanLines;
  eval(slice(wt,'_torRefresh')); global._torRefresh=_torRefresh;
  eval(slice(wt,'resolveTimeOff'));
  var orig = {id:'tor-i', techName:'Isai', type:'vacation', startDate:'2026-12-28', endDate:'2026-12-29', hours:null, status:'approved'};
  global.DB = { settings:{payroll:{}}, team:[{name:'Isai',hireDate:'2025-09-08'}], timeOffRequests:[orig],
    workDays:[{id:'wd-toff-tor-i-2026-12-28',techName:'Isai',date:'2026-12-28',dayType:'vacation',totalPaidMins:480},{id:'wd-toff-tor-i-2026-12-29',techName:'Isai',date:'2026-12-29',dayType:'vacation',totalPaidMins:480}] };
  global._pyAskText=function(){
    // while the dialog is open, a cloud pull replaces both lists with fresh objects
    DB.timeOffRequests = [Object.assign({}, orig)];
    DB.workDays = DB.workDays.map(function(d){ return Object.assign({}, d); });
    return Promise.resolve('Plans changed');
  };
  await resolveTimeOff('tor-i','cancelled');
  var cur = DB.timeOffRequests[0];
  ok('cancel lands on the CURRENT request object (page shows cancelled)', cur.status==='cancelled' && /Plans changed/.test(cur.denyReason) && cur!==orig);
  ok('…and on the current day records (0 h)', DB.workDays.every(function(d){ return d.totalPaidMins===0; }));
  console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
