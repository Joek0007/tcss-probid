// r357 — staging 2026-12-04: one save with NOTHING changed still sent ~45 app_collections upserts + 9 margin_floors
// upserts (×3 passes) + a margin_floors SELECT. Runs the REAL js/collections_db.js against a fake Supabase client.
const fs = require('fs');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const coll = fs.readFileSync(__dirname + '/../js/collections_db.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r357 unchanged collections + margin floors are not re-sent ──');

const calls = []; let refuse = false;
const store = { payrollLog: [ { item_id:'p1', data:{ id:'p1', week:'2026-11-23', total:40 } }, { item_id:'p2', data:{ id:'p2', week:'2026-11-30', total:38 } } ] };
function q(table){
  const st = { table, op:null, f:{} };
  const api = {
    select(){ st.op = st.op || 'select'; return api; },
    eq(k, v){ st.f[k] = v; return api; },
    in(k, v){ st.f[k + '_in'] = v; return api; },   // r505: the cloud check for never-confirmed items
    upsert(row){ st.op = 'upsert'; st.row = row; return api; },
    update(row){ st.op = 'update'; st.row = row; return api; },
    then(res){ calls.push(st.op + ':' + (st.row && st.row.item_id || st.f.item_id || st.f.collection || ''));
      if (st.op === 'select') { var rows = store[st.f.collection] || []; if (st.f.item_id_in) rows = rows.filter(function(r){ return st.f.item_id_in.indexOf(r.item_id) >= 0; }); return res({ data: rows, error:null }); }
      return res(refuse ? { error:{ message:'permission denied' } } : { error:null }); }
  };
  return api;
}
global.window = { _sb: { from: q }, location:{ search:'' } };
global.location = { search:'' }; global.localStorage = { getItem(){ return null; } };
eval(coll);
const C = window.CollectionsDB;

(async () => {
  const items = await C.load('payrollLog');
  ok('load returns the cloud items', items.length === 2);
  calls.length = 0;
  let r = await C.syncArray('payrollLog', items, ['p1','p2']);
  ok('an unchanged save sends NOTHING (was one upsert per item every save)', r.ok && calls.length === 0);
  items[1].total = 39;
  calls.length = 0; r = await C.syncArray('payrollLog', items, ['p1','p2']);
  ok('editing one item sends exactly that one', calls.length === 1 && calls[0] === 'upsert:p2');
  calls.length = 0; await C.syncArray('payrollLog', items, ['p1','p2']);
  ok('…and after it is confirmed, nothing again', calls.length === 0);
  items.push({ id:'p3', week:'2026-12-07', total:8 });
  calls.length = 0; await C.syncArray('payrollLog', items, ['p1','p2']);
  ok('a new item (no baseline) is checked against the cloud, then sent', calls.filter(c => !/^select/.test(c)).length === 1 && calls.indexOf('upsert:p3') >= 0);
  const key = JSON.stringify(Object.keys(C._hashes.payrollLog).sort());
  calls.length = 0; await C.syncArray('payrollLog', items.filter(x => x.id !== 'p1'), ['p1','p2','p3']);
  ok('a removed item is retired (update is_active=false) and its baseline dropped', calls.length === 1 && calls[0] === 'update:p1' && !C._hashes.payrollLog.p1 && key.includes('p1'));
  ok('key order does not count as a change', C._stable({ a:1, b:{ y:2, x:1 } }) === C._stable({ b:{ x:1, y:2 }, a:1 }));
  refuse = true; items[2].total = 9;
  r = await C.syncArray('payrollLog', items, []);
  ok('a refused write returns an error (not swallowed)…', !!r.error);
  refuse = false; calls.length = 0; await C.syncArray('payrollLog', items, []);
  ok('…and is NOT marked confirmed, so the next pass sends it again', calls.some(c => c === 'upsert:p3'));

  ok('full save: a refused collection write reaches the r348 unsent list (_pushErr), baseline only advances on success',
     /if \(_csr && _csr\.error\) \{ _pushErr\('app_collections '\+_bk/.test(auth));
  ok('margin floors: one row builder, baseline from the pull, changed-only push',
     /function _marginFloorRow\(mf\)/.test(auth) && /_rowSynced\('margin_floors', m\.jobType, _marginFloorRow\(m\)\)/.test(auth) &&
     /if \(!_rowDirty\('margin_floors', mf\.jobType, _mfRow\)\) continue;/.test(auth) && /_rowSynced\('margin_floors', mf\.jobType, _mfRow\)/.test(auth));
  ok('margin floors reconcile SELECT only runs when a confirmed floor was removed locally (or no baseline)',
     /var _mfNeedRec = !_mfKeys\.length \|\| _mfKeys\.some\(function\(k\)\{ return !_mfLocal\[k\]; \}\);/.test(auth) && /if \(_mfNeedRec\) try \{/.test(auth));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
