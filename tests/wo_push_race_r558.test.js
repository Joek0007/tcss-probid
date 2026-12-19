// r558: a download landing while a WO push is in flight must not bring back the older copy.
const fs=require('fs'), assert=require('assert');
const W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8'), A=fs.readFileSync(__dirname+'/../js/auth.js','utf8');
let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
t('local copy gets the same stamp as the cloud row', ()=>assert.ok(/var _woStamp = new Date\(\)\.toISOString\(\);\s*wo\.updatedAt = _woStamp;/.test(W) && /updated_at:\s+_woStamp,/.test(W)));
t('after a saved push, an older swapped-in copy is replaced', ()=>assert.ok(/_woList\[_woAt\] !== wo && _tsMs\(_woList\[_woAt\]\.updatedAt\) < _tsMs\(_woStamp\)\) \{ _woList\[_woAt\] = wo;/.test(W)));
// replay the 12/18 race with the real merge
eval(A.slice(A.indexOf('function _tsMs('), A.indexOf('function _tsMs(')+200).split('\n')[0]);
eval(A.slice(A.indexOf('function _lwwMerge('), A.indexOf('// r356 (prod/staging')));
const stale={id:'w1', status:'Scheduled', updatedAt:'2026-12-18T06:25:24Z'};        // the download left before the push
const local={id:'w1', status:'Invoice Sent (By E-MAIL)', updatedAt:'2026-12-18T06:25:24Z'};
t('before r558: equal stamps → the old cloud copy wins (the bug)', ()=>assert.strictEqual(_lwwMerge([stale],[local],[])[0].status,'Scheduled'));
local.updatedAt='2026-12-18T06:25:50Z';   // r558: the push stamps the local copy first
t('r558: the pushed copy is newer → it stays', ()=>assert.strictEqual(_lwwMerge([stale],[local],[])[0].status,'Invoice Sent (By E-MAIL)'));
console.log(n+' passed');
