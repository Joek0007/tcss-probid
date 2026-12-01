// r317 — a SYNCED work order outside the cloud working window must never be re-created (resurrected)
// or blind-pushed over a newer cloud copy. Runs the REAL _woOutsideDecision / _woReconcileOutsideWindow
// (auth.js) against a fake _sb, and checks both pulls (office + tech) use them.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(name){ var i=src.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; }
  var a=src.lastIndexOf('async ', i); return src.slice((a>=0&&a===i-6)?a:i, j+1); }
console.log('── r317 outside-window WOs: no resurrection, no stale clobber ──');
var marked=[]; var _officeMarkSynced=function(t,w){ marked.push(w.id); };
var queried=[];
var _sb={ from:function(){ return { select:function(){ return { in:function(col,ids){ queried.push(ids.length);
  return Promise.resolve({ data: ids.filter(function(i){ return CLOUD[i]!==undefined; }).map(function(i){ return { id:i, updated_at:CLOUD[i] }; }), error:null }); } }; } }; } };
var CLOUD={};
eval([slice('_tsMs'), slice('_woOutsideDecision'), slice('_woReconcileOutsideWindow')].join(';\n'));
(async function(){
  ok('no cloud row → gone (deleted elsewhere, never re-created)', _woOutsideDecision({updatedAt:'2026-12-01T05:00:00Z'}, undefined)==='gone');
  ok('local newer than cloud → push (genuine offline edit)', _woOutsideDecision({updatedAt:'2026-12-01T05:00:00Z'}, '2026-11-30T00:00:00Z')==='push');
  ok('local equal to cloud → drop (untouched copy, no push)', _woOutsideDecision({updatedAt:'2026-11-30T00:00:00Z'}, '2026-11-30T00:00:00Z')==='drop');
  ok('local older than cloud → drop (never clobber a newer cloud edit)', _woOutsideDecision({updatedAt:'2026-11-01T00:00:00Z'}, '2026-11-30T00:00:00Z')==='drop');

  CLOUD={ 'wo-real':'2026-11-30T00:00:00Z', 'wo-edited':'2026-11-30T00:00:00Z' };
  var list=[{id:'wo-1',updatedAt:'2026-11-22T00:00:00Z'},{id:'wo-real',updatedAt:'2026-11-30T00:00:00Z'},{id:'wo-edited',updatedAt:'2026-12-01T01:00:00Z'}];
  var r=await _woReconcileOutsideWindow(list);
  ok('deleted test WO (wo-1) is NOT pushed', r.push.every(function(w){return w.id!=='wo-1';}) && r.gone===1);
  ok('untouched real WO is NOT pushed', r.push.every(function(w){return w.id!=='wo-real';}));
  ok('offline-edited WO IS pushed', r.push.length===1 && r.push[0].id==='wo-edited');
  ok('nothing held when the check succeeds', r.keep.length===0);

  queried=[]; var big=[]; for(var i=0;i<320;i++) big.push({id:'x'+i});
  await _woReconcileOutsideWindow(big);
  ok('ids checked in chunks of ≤150', queried.length===3 && Math.max.apply(null,queried)<=150);

  _sb={ from:function(){ return { select:function(){ return { in:function(){ return Promise.resolve({data:null,error:{message:'offline'}}); } }; } }; } };
  marked=[]; var r2=await _woReconcileOutsideWindow([{id:'wo-a'},{id:'wo-b'}]);
  ok('check fails → held locally, nothing pushed', r2.push.length===0 && r2.keep.length===2);
  ok('check fails → snapshot baselined so the sweep cannot blind-push', marked.join()==='wo-a,wo-b');

  // wiring: neither pull may treat "synced + unknown baseline" as an edit any more
  ok('office/tech pulls no longer use (_synced!==true || _officeDirty) for WOs', src.indexOf("(w._synced !== true || _officeDirty('work_orders', w))")<0);
  ok('office pull reconciles outside-window synced WOs', /_woRec = await _woReconcileOutsideWindow\(/.test(src));
  ok('tech pull reconciles outside-window synced WOs', /_woRecT = await _woReconcileOutsideWindow\(/.test(src));
  var fb=slice('fetchWorkOrderById'), fc=slice('fetchWorkOrdersCloud');
  ok('fetchWorkOrderById seeds the changed-only baseline', /_officeMarkSynced\('work_orders', w\)/.test(fb));
  ok('fetchWorkOrdersCloud seeds the changed-only baseline', /_officeMarkSynced\('work_orders', w\)/.test(fc));

  console.log((fail===0?'✅':'❌')+' r317 no-resurrect: '+pass+' passed, '+fail+' failed');
  process.exit(fail===0?0:1);
})();
