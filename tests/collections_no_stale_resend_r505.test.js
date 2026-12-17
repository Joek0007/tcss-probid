// r505 — Joe's Edge (12/16 11:04 PM): after a build reload it re-sent all 23 shared log items it held. The confirmed-copy
// memory lived in page memory only. Now it survives a reload, and an item with no memory is checked against the cloud first.
const fs = require('fs');
const coll = fs.readFileSync(__dirname + '/../js/collections_db.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r505 shared log items: no old copies re-sent after a reload ──');
const calls = [], ls = {};
const store = { lunchFlags: [ { item_id:'f1', data:{ id:'f1', techName:'Joe', status:'resolved', resolvedBy:'Dawn' } },
                              { item_id:'f2', data:{ id:'f2', techName:'Lisa', status:'pending' } } ] };
function q(){ const st = { op:null, f:{} }; const api = {
  select(){ st.op = st.op || 'select'; return api; }, eq(k, v){ st.f[k] = v; return api; }, in(k, v){ st.f[k + '_in'] = v; return api; },
  upsert(row){ st.op = 'upsert'; st.row = row; return api; }, update(row){ st.op = 'update'; st.row = row; return api; },
  then(res){ calls.push(st.op + ':' + (st.row && st.row.item_id || '')); if (st.op === 'select'){ var rows = store[st.f.collection] || [];
      if (st.f.item_id_in) rows = rows.filter(r => st.f.item_id_in.indexOf(r.item_id) >= 0);
      if (st.f.is_active === true) rows = rows.filter(r => r.is_active !== false); return res({ data: rows, error:null }); }
    if (st.op === 'upsert'){ var arr = store[st.row.collection] = store[st.row.collection] || []; var i = arr.findIndex(r => r.item_id === st.row.item_id);
      if (i >= 0) arr[i] = { item_id:st.row.item_id, data:st.row.data }; else arr.push({ item_id:st.row.item_id, data:st.row.data }); }
    return res({ error:null }); } }; return api; }
global.window = { _sb: { from: q }, location:{ search:'' } };
global.location = { search:'' };
global.localStorage = { getItem(k){ return ls[k] || null; }, setItem(k, v){ ls[k] = v; } };
global.setTimeout = function(f){ f(); };
eval(coll);
let C = window.CollectionsDB;
(async () => {
  // 1) a device that never loaded this session holds an OLD copy of f1 (still pending) — the cloud has it resolved
  calls.length = 0;
  let r = await C.syncArray('lunchFlags', [ { id:'f1', techName:'Joe', status:'pending' }, { id:'f2', techName:'Lisa', status:'pending' } ], []);
  ok('old copy of an item the cloud has differently → NOT sent (Dawn\'s resolve stays)', r.ok && calls.indexOf('upsert:f1') < 0 && store.lunchFlags[0].data.status === 'resolved');
  ok('an identical copy → not sent either', calls.indexOf('upsert:f2') < 0);
  // 2) a brand-new item made on this device → sent
  calls.length = 0;
  await C.syncArray('lunchFlags', [ { id:'f3', techName:'Lisa', status:'pending' } ], []);
  ok('a new item is sent', calls.indexOf('upsert:f3') >= 0);
  // 3) reload: memory restored from this browser → a real local edit is sent, an unchanged item is not, with no cloud check
  const items = await C.load('lunchFlags');
  eval(coll); C = window.CollectionsDB;            // a fresh page (new build)
  calls.length = 0;
  await C.syncArray('lunchFlags', items, []);
  ok('after a reload: nothing sent and nothing re-checked when nothing changed', calls.length === 0);
  items[1].status = 'resolved';
  calls.length = 0;
  await C.syncArray('lunchFlags', items, []);
  ok('after a reload: a real edit is still sent', calls.join(',') === 'upsert:f2');
  ok('the memory is a short fingerprint, not the whole item', /^f[0-9a-z]+\.\d+$/.test(Object.values(C._hashes.lunchFlags)[0]));
  // 4) a download keeps a never-sent new item, but never brings back one the cloud retired
  store.lunchFlags.push({ item_id:'f9', data:{ id:'f9', techName:'Old', status:'resolved' }, is_active:false });
  const merged = await C.loadKeepingNew('lunchFlags', [ { id:'n1', techName:'Lisa', status:'pending' }, { id:'f9', techName:'Old', status:'pending' } ]);
  ok('download keeps a never-sent new item', merged.some(d => d.id === 'n1'));
  ok('…but not one the cloud already has (retired)', !merged.some(d => d.id === 'f9'));
  const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
  ok('the app download uses it, and the baseline is only what the cloud confirmed', /CollectionsDB\.loadKeepingNew\(_cname, DB\[_cname\]\|\|\[\]\)/.test(auth) && /window\.__collBaselines\[_cname\] = Object\.keys\(CollectionsDB\._hashes\[_cname\]\|\|\{\}\);/.test(auth));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
