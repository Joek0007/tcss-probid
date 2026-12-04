// r349 — prod 2026-12-04: a delete matching NOTHING kept its tombstone forever (2 POs ×53, 2 wo_labor ids ×166 per day,
// rows long gone). Runs the REAL _delDone from js/auth.js against a fake database.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r349 a delete of an already-gone row stops retrying ──');
const i = src.indexOf('async function _delDone('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; }
let rows = {}, lookupErr = false;
global._sb = { from: t => ({ select: () => ({ eq: (c, id) => ({ limit: async () => lookupErr ? { error: { message: 'timeout' } } : { data: (rows[t] || []).filter(x => x === id).map(x => ({ id: x })) } }) }) }) };
eval('global._delDone = ' + src.slice(i, j + 1).replace(/^async function _delDone/, 'async function'));
(async () => {
  ok('row really deleted (row returned) → done', await _delDone('purchase_orders', 'p1', { data: [{ id: 'p1' }] }));
  ok('delete errored → keep retrying', !(await _delDone('purchase_orders', 'p1', { error: { message: 'x' } })));
  rows = { purchase_orders: [] };
  ok('0 rows and the row does not exist → done (stops retrying)', await _delDone('purchase_orders', '984e', { data: [] }));
  rows = { wo_labor: ['te-1'] };
  ok('0 rows but the row is STILL there (delete refused) → keep retrying', !(await _delDone('wo_labor', 'te-1', { data: [] })));
  rows = {}; lookupErr = true;
  ok('0 rows and the lookup itself fails → keep retrying (never guess)', !(await _delDone('wo_labor', 'x', { data: [] })));
  lookupErr = false;
  const tables = ['work_orders','purchase_orders','time_entries','contracts','recurring_contracts','wo_parts','wo_labor','wo_expenses','wo_checklist','app_invoices'];
  ok('all 10 hard/flag delete loops use it', tables.every(t => src.indexOf("_delDone('" + t + "'") > 0) && src.indexOf('if (_delFailed(_r') < 0);
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
