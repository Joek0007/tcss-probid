// r598: a device that wakes up after another device ended the day re-checks the clock with the server (any page)
const assert=require('assert'),fs=require('fs'),vm=require('vm');
const F=fs.readFileSync(__dirname+'/../js/field.js','utf8');
let n=0; const ok=(c,m)=>{assert.ok(c,m); n++;};
const fn=F.slice(F.indexOf('var _clockResyncAt = 0;'), F.indexOf('if (typeof window !== \'undefined\'){', F.indexOf('var _clockResyncAt = 0;')));
ok(!/page-field/.test(fn), 'no longer limited to the Time Clock page');
ok(/document\.addEventListener\('visibilitychange'/.test(F) && /window\.addEventListener\('pageshow'/.test(F), 'checks on wake (visibilitychange + pageshow), not only focus');
const calls=[]; const c={ document:{visibilityState:'visible'}, _currentUser:{id:'u'}, Date, restoreClockSession:o=>calls.push(o) };
vm.createContext(c); vm.runInContext(fn, c);
c._refreshClockView(); ok(calls.length===1 && calls[0].resync===true, 'wake → resync with the server');
c._refreshClockView(); ok(calls.length===1, 'at most once every 15 s');
c.document.visibilityState='hidden'; c._clockResyncAt=0; c._refreshClockView(); ok(calls.length===1, 'not while hidden');
c.document.visibilityState='visible'; c._currentUser=null; c._refreshClockView(); ok(calls.length===1, 'not before sign-in');
const W=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8');
ok(/if \(typeof navigator!=='undefined' && navigator\.onLine===false\) return;\s*if \(typeof _clockPending==='function' && _clockPending\(\)>0\) return;/.test(W), 'resync still never runs offline or with punches waiting');
ok(/var _endedAt = await _clockShiftEndedElsewhere\(\);\s*if \(_endedAt\) \{/.test(F) && /already ended at '\+/.test(F), 'End Day asks the server first and sends nothing if the shift was already ended');
ok(/setTimeout\(function\(\)\{ res\(null\); \}, 3000\)/.test(F) && /_clockPending\(\)>0\) return null;/.test(F), 'the End Day check waits at most 3 s and is skipped offline / with punches waiting');
console.log('r598 clock wake resync: '+n+' passed');
