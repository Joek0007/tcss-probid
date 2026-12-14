// r493: story test 1 leftovers — screens redraw after a sync, readable dates, hand-off keeps the job link.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r493 story-1 display fixes ──');
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const C=R('js/core.js'), F=R('js/field.js'), T=R('js/tools.js');
const rr=C.slice(C.indexOf('function _rerenderActivePage'), C.indexOf('window._rerenderActivePage'));
ok('Tools list + Pending Verify redraw after a sync', /tools:\s+function\(\)\{ if\(typeof renderTools==='function'\) renderTools\(\); try \{ if\(typeof renderPendingVerifyTab==='function'\) renderPendingVerifyTab\(\);/.test(rr));
// field logs due: run the filter on sample data
const paint=F.slice(F.indexOf('function _paintFieldLogsDue'), F.indexOf('\n}\n', F.indexOf('function _paintFieldLogsDue'))+2);
const work=F.slice(F.indexOf('function _workedWoIdsToday'), F.indexOf('\n}\n', F.indexOf('function _workedWoIdsToday'))+2);
const el={style:{},innerHTML:''};
const run=new Function('DB','_woFieldLogs','document','escHtml','_getWOStatusDef','_clockCurrentWOId', work+paint+'; _paintFieldLogsDue("Tim","2026-12-13"); return el;'.replace('return el;',''));
const DB={timeEntries:[{techName:'Tim',date:'2026-12-13',woId:'w1',source:'clock'},{techName:'Tim',date:'2026-12-13',woId:'gone',source:'clock'},{techName:'Tim',date:'2026-12-13',woId:'w2',source:'clock'}],
  workOrders:[{id:'w1',woNumber:'WO-1',status:'Open',description:'Cams'},{id:'w2',woNumber:'WO-2',status:'BILLED',description:'Old'}]};
run(DB,{},{getElementById:()=>el},s=>String(s),st=>({open: st!=='BILLED'}),()=>null);
ok('Field Logs Due lists only open jobs the device holds (no bare "Work Order" row)', /WO-1/.test(el.innerHTML) && !/WO-2/.test(el.innerHTML) && !/>Work Order</.test(el.innerHTML));
ok('lunch flag dates read like the clock exceptions (Tue, Dec 8)', /calDate\(d\)\.toLocaleDateString\('en-US',\{weekday:'short',month:'short',day:'numeric'\}\)/.test(F));
const mv=T.slice(T.indexOf('function _executeTransferMove'), T.indexOf('DB.toolCheckouts.push(_recvCo);'));
ok('a hand-off carries the work-order link to the new record', /woId:\s+co\.woId\|\|''/.test(mv) && /woNumber:\s+co\.woNumber\|\|''/.test(mv));
console.log((fail?'❌':'✅')+' story-1 display fixes: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
