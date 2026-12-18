// r536 — a decision made while a download is on its way is not undone by that download (Story 5, 12/17: the office denied a
// clock request during a Refresh; the download, which had left before, put "pending" back on screen with live Approve/Deny).
const fs = require('fs');
const coll = process.env.R536_COLL ? fs.readFileSync(process.env.R536_COLL, 'utf8') : fs.readFileSync(__dirname + '/../js/collections_db.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; } else { fail++; console.log('  ✗ ' + n); } }
const ls = {}, sent = [];
let store = [ { item_id:'cr1', data:{ id:'cr1', techName:'TCSS Tech #1', status:'pending' } }, { item_id:'cr2', data:{ id:'cr2', techName:'Lisa', status:'pending' } } ];
let hold = null;            // when set, a select reply waits for this promise (a download that left before the change)
function q(){ const st = { op:null, f:{} }; const api = {
  select(){ st.op = st.op || 'select'; return api; }, eq(k, v){ st.f[k] = v; return api; }, in(k, v){ st.f[k + '_in'] = v; return api; },
  upsert(row){ st.op = 'upsert'; st.row = row; return api; }, update(row){ st.op = 'update'; st.row = row; return api; },
  then(res){
    if (st.op === 'select'){ const snap = JSON.parse(JSON.stringify(store)); const go = () => { let rows = snap; if (st.f.item_id_in) rows = rows.filter(r => st.f.item_id_in.indexOf(r.item_id) >= 0); res({ data: rows, error:null }); }; return hold ? hold.then(go) : go(); }
    if (st.op === 'upsert'){ sent.push(st.row.item_id); const i = store.findIndex(r => r.item_id === st.row.item_id); store[i] = { item_id:st.row.item_id, data:JSON.parse(JSON.stringify(st.row.data)) }; }
    return res({ error:null }); } }; return api; }
global.window = { _sb: { from: q }, location:{ search:'' } };
global.location = { search:'' };
global.localStorage = { getItem(k){ return ls[k] || null; }, setItem(k, v){ ls[k] = v; } };
global.setTimeout = function(f){ f(); };
eval(coll);
const C = window.CollectionsDB;
(async () => {
  let local = await C.load('clockRequests');                       // the office device has both, confirmed
  // a download leaves (its reply is held back) …
  let release; hold = new Promise(r => { release = r; });
  const dl = C.loadKeepingNew('clockRequests', local);
  await new Promise(r => setImmediate(r));                          // the request has left with the old copy
  // … the office denies cr1 on this device and the server takes it (direct update, like _crSetDecision)
  local[0].status = 'denied'; local[0].decidedBy = 'Test Office';
  store[0] = { item_id:'cr1', data:JSON.parse(JSON.stringify(local[0])) };
  // … then the old download arrives (its snapshot was taken before the deny)
  release(); const merged = await dl; hold = null;
  const m1 = merged.find(d => d.id === 'cr1');
  ok('the device keeps its decision (denied), not the older download (pending)', m1 && m1.status === 'denied');
  ok('an item this device did not touch takes the download as before', merged.find(d => d.id === 'cr2').status === 'pending');
  // the next push sends the kept change (idempotent here) and confirms it; the one after sends nothing
  sent.length = 0; await C.syncArray('clockRequests', merged, ['cr1','cr2']);
  ok('the kept change is sent once', sent.join(',') === 'cr1');
  sent.length = 0; await C.syncArray('clockRequests', merged, ['cr1','cr2']);
  ok('then nothing is sent', sent.length === 0);
  // someone else's newer change still arrives on a later download when this device changed nothing
  store[1] = { item_id:'cr2', data:{ id:'cr2', techName:'Lisa', status:'approved', decidedBy:'Dawn' } };
  const m2 = await C.loadKeepingNew('clockRequests', merged);
  ok("another person's change arrives", m2.find(d => d.id === 'cr2').status === 'approved');
  console.log((fail ? '✗' : '✓') + ' collections_keep_local_decision_r536: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
