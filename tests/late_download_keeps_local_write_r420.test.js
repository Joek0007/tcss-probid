// r420 — a download whose request left BEFORE this screen wrote a record must not replace it (the invoice void that undid
// itself, reproduced 2026-12-07). Runs the REAL merge + snapshot helpers from js/auth.js and replays both forms:
//   A) the void's save finished BEFORE the old download was merged  → screen went back to draft
//   B) the void's save finished AFTER the merge                      → screen held draft, then pushed draft over the void
// Plus the PO pull, the save hooks, and that nothing else changes (a download that left AFTER the save still wins).

const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const po  = fs.readFileSync(__dirname + '/../js/purchaseorders.js', 'utf8');
const a = src.indexOf('function _tsMs('), b = src.indexOf('var WO_EXPENSE_WINDOW_DAYS');
if (a < 0 || b < 0) { console.log('✗ could not locate merge helpers in auth.js'); process.exit(1); }
eval(src.slice(a, b));   // _lwwMerge, _localWrite/_lwBegin/_lwEnd/_lwSince, _mergeKeepLocalDirty, _recHash, _officeSnap, _officeMarkSynced, _officeDirty

let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r420 a late download keeps this screen\'s newer write ──');
const has = typeof _lwBegin === 'function' && typeof _lwSince === 'function';
ok('write markers exist (_lwBegin / _lwEnd / _lwSince)', has);
function reset(){ for (const k in _officeSnap) _officeSnap[k] = {}; _officeSnap.invoices = {}; if (has) for (const k in _localWrite) delete _localWrite[k]; }
const sleep = ms => { const t = Date.now() + ms; while (Date.now() < t) {} };

// A) save finished before the old download merged (snapshot already = void)
reset();
(function(){
  const pulledAt = Date.now(); sleep(2);                         // the sync's download leaves (invoice is draft in the cloud)
  const local = { id: 'inv-1', num: 'INV-1', status: 'void', voidedDate: '2026-12-07' };   // user voids
  if (has) { _lwBegin('invoices', 'inv-1'); }
  _officeMarkSynced('invoices', local);                          // void's save succeeded
  if (has) { _lwEnd('invoices', 'inv-1'); }
  const merged = _mergeKeepLocalDirty('invoices', [{ id: 'inv-1', num: 'INV-1', status: 'draft' }], [local], [], pulledAt);
  ok('A: old download arrives after the void was saved → screen keeps VOID', merged[0].status === 'void', 'got ' + merged[0].status);
  ok('A: nothing to re-send afterwards', !_officeDirty('invoices', merged[0]));
})();

// B) save still in flight when the old download merged; no confirmed version yet (first sync after a page load)
reset();
(function(){
  const pulledAt = Date.now(); sleep(2);
  const local = { id: 'inv-2', num: 'INV-2', status: 'void' };
  if (has) _lwBegin('invoices', 'inv-2');                         // void's save started, not finished
  const merged = _mergeKeepLocalDirty('invoices', [{ id: 'inv-2', num: 'INV-2', status: 'draft' }], [local], [], pulledAt);
  ok('B: old download arrives while the void is still saving → screen keeps VOID', merged[0].status === 'void', 'got ' + merged[0].status);
  _officeMarkSynced('invoices', local); if (has) _lwEnd('invoices', 'inv-2');   // the save then finishes
  ok('B: so the background push has no draft to send over the void', merged[0].status === 'void' && !_officeDirty('invoices', merged[0]));
})();

// unchanged behaviour
reset();
(function(){
  const local = { id: 'inv-3', status: 'void' };
  if (has) { _lwBegin('invoices', 'inv-3'); _lwEnd('invoices', 'inv-3'); }
  _officeMarkSynced('invoices', local); sleep(2);
  const pulledAt = Date.now();                                   // this download left AFTER the save
  const merged = _mergeKeepLocalDirty('invoices', [{ id: 'inv-3', status: 'paid' }], [local], [], pulledAt);
  ok('a download that left AFTER this screen\'s save still wins (someone else\'s newer change shows up)', merged[0].status === 'paid');
})();
reset();
(function(){
  const merged = _mergeKeepLocalDirty('invoices', [{ id: 'inv-4', status: 'sent' }], [{ id: 'inv-4', status: 'draft' }], [], Date.now() - 10);
  ok('a record this screen never wrote takes the download as before', merged[0].status === 'sent');
  const m2 = _mergeKeepLocalDirty('invoices', [{ id: 'inv-5', status: 'sent' }], [{ id: 'inv-5', status: 'draft' }], []);
  ok('callers that pass no download time behave exactly as before', m2[0].status === 'sent');
})();

// wiring
ok('invoice pull notes when its requests leave and passes it to the merge',
   /var _invPullAt = Date\.now\(\);[\s\S]{0,120}var _recentQ/.test(src) && /_mergeKeepLocalDirty\('invoices', cloudInvs, DB\.invoices, localOnlyInv, _invPullAt\)/.test(src));
ok('a marked record is kept BEFORE the old copy is marked confirmed', /if \(lr && pulledAt != null && _lwSince\(table, cr\.id, pulledAt\)\) return lr;/.test(src) &&
   src.indexOf('_lwSince(table, cr.id, pulledAt)') < src.indexOf("_officeMarkSynced(table, cr);"));
ok('invoice save marks at its first line and on finish (also the background sweep)',
   /_lwBegin\('invoices', inv0\.id\);   \/\/ r420: first line/.test(src) && /finally \{ _lwEnd\('invoices', inv0\.id\); \}/.test(src) &&
   /_lwBegin\('invoices', inv0\.id\);   \/\/ r420\n\s*var \{ error: invErr \} = await Promise\.resolve\(/.test(src));
ok('PO pull keeps a PO this screen saved after the download left', /var _poPullAt = Date\.now\(\);/.test(src) && /_lwSince\('purchase_orders', cp\.id, _poPullAt\)\) \? lp : cp/.test(src));
ok('PO save marks at its first line and on finish (covers the line rewrite)', /_lwBegin\('purchase_orders', po && po\.id\);/.test(po) && /finally \{ if \(typeof _lwEnd === 'function'\) _lwEnd\('purchase_orders', po && po\.id\); \}/.test(po));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
