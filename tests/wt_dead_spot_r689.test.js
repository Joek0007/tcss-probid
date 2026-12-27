// r689 — found running the 4 pre-pilot Work Tracking checks with 3 real logins (owner, lead, helper) on staging:
// (1) a dead spot (phone "online", nothing gets through) LOST a tap — now queued + retried every 30 s;
// (2) a refresh in a dead spot wiped the job to "No items" — now keeps what the screen had;
// (3) an out-of-date build's write gate answered "no error, no row" — treated as saved (null in the list, and the offline
//     queue would drop the work as "sent") — now "not saved";
// (4) the Field View header said "● Online" while offline.
// Runs the REAL worktracking.js functions in a sandbox with a fake server.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const store = {}, toasts = [], intervals = [];
const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; } });
const conn = [];
const sb = { DB:{ settings:{}, workOrders:[] }, console, setTimeout, clearTimeout, setInterval:(f, ms) => { intervals.push([f, ms]); return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array,
  localStorage:{ getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s), saveDB(){}, showToast(m, t){ toasts.push([String(m), t]); }, hasPermission(){ return true; }, logTimeEvent(){},
  document:{ getElementById(){ return null; }, querySelectorAll(sel){ return sel === '.wt-fv-conn' ? conn : []; }, addEventListener(){}, createElement: el, head:el(), body:el(), visibilityState:'visible' },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'u1' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
const run = c => vm.runInContext(c, sb);

// fake server: mode 'ok' | 'nosignal' | 'gate' (version gate: no error, no row) | 'refuse'
run(`var __mode='ok', __saved=[];
_sb = { from: function(t){ var b = {
  _t:t,
  upsert: function(row){ this._row=row; return this; }, insert: function(row){ this._row=row; return this; },
  select: function(){ return this; }, single: function(){ var me=this;
    if (__mode==='nosignal') return Promise.resolve({ data:null, error:{ message:'TypeError: Failed to fetch' } });
    if (__mode==='refuse')   return Promise.resolve({ data:null, error:{ code:'42501', message:'new row violates row-level security policy' } });
    if (__mode==='gate')     return Promise.resolve({ data:null, error:null });
    __saved.push([me._t, me._row]); return Promise.resolve({ data:Object.assign({ id:'srv_'+__saved.length }, me._row), error:null }); },
  eq: function(){ return this; }, order: function(){ return this; }, limit: function(){ return this; } }; return b; } };
WT.online = true; WT.data.p1 = { checkoffs:[], flags:[], items:[{ id:'i1', room_id:'r1', name:'Cat6' }], rooms:[{ id:'r1', room_number:'101' }] };
function co(id, status){ return { item_id:id, project_id:'p1', phase:'rough_in', status: status||'complete', photos:[], checked_by:[{ user_id:'u1', user_name:'Helper' }] }; }`);

(async () => {
  // ── (1) dead spot: tech's own check-off is queued, not lost
  run("__mode='nosignal'; localStorage.removeItem(WT_OFFLINE_KEY);");
  let r = await run("wtSaveCheckoff(co('i1'))");
  ok(r && r.__queued === true, 'no signal while "online": the check-off is queued (was: thrown away with an error toast)');
  ok(run("wtQueueGet().length") === 1 && run("WT.data.p1.checkoffs[0].status") === 'complete', 'queued on the phone and shown as done');
  let threw = '';
  try { await run("wtSaveCheckoff(Object.assign(co('i1','rejected'), { rejection_reason:'x' }))"); } catch(e){ threw = e.message; }
  ok(/No signal — not saved/.test(threw), 'a lead action (send back) is NOT half-queued — it says plainly it wasn\'t saved');
  run("__mode='refuse'");
  threw = ''; try { await run("wtSaveCheckoff(co('i1'))"); } catch(e){ threw = e.code || e.message; }
  ok(threw === '42501' && run("wtQueueGet().length") === 1, 'a server refusal is never queued as "no signal"');
  ok(run("_wtIsNetworkFail({ message:'Load failed' })") && run("_wtIsNetworkFail({ message:'NetworkError when attempting to fetch resource.' })") && !run("_wtIsNetworkFail({ code:'42501', message:'permission denied' })"), 'network-failure test covers Chrome, Safari and Firefox wording, not refusals');
  // flag
  run("__mode='nosignal'");
  r = await run("wtSaveFlag({ project_id:'p1', title:'x', photos:[] })");
  ok(r && r.__queued === true && run("wtQueueGet().length") === 2, 'a site issue reported in a dead spot is queued too');
  // retry timer
  ok(intervals.some(x => x[1] === 30000), 'a 30 s retry runs while the phone says it\'s online');
  run("__mode='ok'");
  await run("wtFlushOfflineQueue()");
  ok(run("wtQueueGet().length") === 0 && run("__saved.length") === 2, 'when signal is back the retry sends both');

  // ── (3) version gate: "no error, no row" is NOT saved
  run("__mode='gate'; WT.data.p1.checkoffs=[];");
  threw = ''; try { await run("wtSaveCheckoff(co('i1'))"); } catch(e){ threw = e.message; }
  ok(/Not saved — ProBid was updated/.test(threw), 'out-of-date build: the save says "Not saved — ProBid was updated"');
  ok(run("WT.data.p1.checkoffs.filter(function(x){ return x==null; }).length") === 0, 'and no null goes into the list (it did)');
  run("WT.online=false;"); await run("wtSaveCheckoff(co('i1'))"); run("WT.online=true;");
  await run("wtFlushOfflineQueue(true)");
  ok(run("wtQueueGet().length") === 1, 'queued work is KEPT when the gate answers — not dropped as "sent"');
  run("__mode='ok'"); await run("wtFlushOfflineQueue(true)");
  ok(run("wtQueueGet().length") === 0, 'and sent after the refresh');

  // ── (2) a failed refresh keeps the job
  const wt = R('js/worktracking.js');
  ok(/var _pick = function\(res, key\)\{ return \(res && !res\.error && res\.data\) \? res\.data : \(_prev\[key\] \|\| \[\]\); \};/.test(wt), 'a part that fails to load keeps what the screen had');
  ok(/if \(!_anyErr\) \{ WT\.loadedAt/.test(wt), 'a partly failed load is not stamped as fresh (it tries again)');
  ok(/wtQueueGet\(\)\.forEach\(function\(a\)\{ if \(a && a\.type === 'checkoff' && a\.data && a\.data\.project_id === projId\) _wtKeepLocal\(a\.data\); \}\)/.test(wt), 'work still waiting on the phone stays shown as done after a refresh');
  ok(/wtLoadProjectData\(pid, \{ quiet:true \}\)/.test(wt), 'the 45 s background refresh stays quiet in a dead spot');

  // ── (4) Field View header follows online/offline
  conn.push({ textContent:'● Online', style:{} });
  run("WT.online=false; wtUpdateOnlineBadge();");
  ok(conn[0].textContent === '● Offline' && conn[0].style.color === '#c62828', 'going offline turns the Field View header to "● Offline"');
  run("WT.online=true; wtUpdateOnlineBadge();");
  ok(conn[0].textContent === '● Online', 'and back to "● Online"');
  ok(/● Sending ' \+ pending \+ ' waiting…'/.test(R('js/field.js')), 'app bar says "Sending N waiting…" (not "Back online") while work is still going out');

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
