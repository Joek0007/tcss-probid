// r487: startup stuck on "?" + blank dashboard when another ProBid tab held the Supabase sign-in lock (reproduced on
// staging 12/13). The app's lock wrapper waits at most 5 s, then goes ahead; real errors are never run twice.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r487 sign-in lock never waits forever ──');
const A=fs.readFileSync(path.join(__dirname,'../js/auth.js'),'utf8');
const a=A.indexOf('var PB_AUTH_LOCK_MAX_MS'), b=A.indexOf('function initSupabase()');
const src=A.slice(a,b);
function load(locks, nl){
  const g={ window:{ supabase:{ navigatorLock: nl } }, navigator:{ locks: locks, userAgent:'t' }, performance:{ now:()=>1 },
            console:{ warn(){} }, setTimeout, clearTimeout, AbortController };
  const f=new Function('window','navigator','performance','console','setTimeout','clearTimeout','AbortController', src+'; return {_pbAuthLock,_bootMark,PB_AUTH_LOCK_MAX_MS};');
  const r=f(g.window,g.navigator,g.performance,g.console,g.setTimeout,g.clearTimeout,g.AbortController); r.g=g; return r;
}
// a browser lock that another tab holds forever: request() only settles when the signal aborts (as browsers do)
function heldLocks(){ const seen=[]; return { seen, request(name, opts, cb){ seen.push(opts); return new Promise((res,rej)=>{ opts.signal.addEventListener('abort', ()=>{ const e=new Error('signal is aborted without reason'); e.name='AbortError'; rej(e); }); }); } }; }
const freeLocks={ request(name, opts, cb){ return Promise.resolve().then(cb); } };
(async()=>{
  // 1. forever-wait (-1) is capped and the work still runs when the lock never frees (AbortError, as measured live)
  const L=heldLocks(); let m=load(L, ()=>{ throw new Error('should not be used'); });
  m.g.window.__bootLog=[];
  const realSet=setTimeout; let capped=null;
  m=load(L); m.g.window.__bootLog=[];
  const t0=Date.now(); const out=await m._pbAuthLock('lock:sb-x-auth-token', 200, async()=>'session');
  ok('busy lock (AbortError) → sign-in work still runs', out==='session');
  ok('gave up after the wait, not forever', Date.now()-t0 < 2000);
  ok('the timeout is written to the startup timeline', m.g.window.__bootLog.some(x=>x.s==='auth-lock-timeout'));
  ok('a forever wait (-1) is capped at 3000 ms', /acquireTimeout < 0 \|\| acquireTimeout > PB_AUTH_LOCK_MAX_MS\) \? PB_AUTH_LOCK_MAX_MS/.test(src) && m.PB_AUTH_LOCK_MAX_MS===3000);
  const t2=Date.now(); await m._pbAuthLock('lock:sb-x-auth-token', -1, async()=>1);
  ok('after one timeout the next wait on that lock is brief (stuck holder remembered)', Date.now()-t2 < 1000);
  ok('uses the same exclusive browser lock with a signal', L.seen[0] && L.seen[0].mode==='exclusive' && !!L.seen[0].signal);
  // 2. try-once (0) is handed to supabase unchanged
  let got=null; m=load(heldLocks(), (n,t,fn)=>{ got=t; return Promise.resolve('nl'); });
  ok('"try once" (0) goes to supabase unchanged', (await m._pbAuthLock('n',0,async()=>1))==='nl' && got===0);
  // 3. a real error inside the work (lock was granted) is passed back, work runs once
  let runs=0, err=null; m=load(freeLocks);
  try { await m._pbAuthLock('n', -1, async()=>{ runs++; const e=new Error('refresh failed'); e.name='AbortError'; throw e; }); } catch(e){ err=e; }
  ok('a real error is passed back, work runs once', err && err.message==='refresh failed' && runs===1);
  // 4. free lock → normal
  m=load(freeLocks); ok('free lock → runs normally', (await m._pbAuthLock('n',-1,async()=>7))===7);
  // 5. no lock support → runs directly
  m=load(undefined); ok('no lock support → runs directly', (await m._pbAuthLock('n',-1,async()=>8))===8);
  // 5. wired into the client + watchdog + report
  ok('client is created with the wrapper', (/createClient\(SUPABASE_URL, SUPABASE_KEY, \{ auth: \{ lock: _pbAuthLock \} \}\)/.test(A) || (/var _sbOpts = \{ auth: \{ lock: _pbAuthLock \} \};/.test(A) && /createClient\(SUPABASE_URL, SUPABASE_KEY, _sbOpts\)/.test(A))));
  ok('watchdog starts with the client', /_bootWatchdog\(\);/.test(A.slice(b, b+600)));
  ok('stuck start is reported once identified', /setTimeout\(_bootReportStuck, 5000\)/.test(A));
  ok('watchdog ignores the login screen', /getElementById\('modal-auth'\)/.test(src));
  console.log((fail?'❌':'✅')+' sign-in lock: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
