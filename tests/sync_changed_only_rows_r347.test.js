// r347 — prod 2026-12-04: every open office device re-upserted EVERY catalog / inventory / templates / team / contracts
// row on every pushAllToCloud (9k–31k requests per 15 min per device; DB slow bursts + statement timeouts), and a long-open
// tab re-pushed its OLD copy (catalog.locations = stock) over newer edits. Runs the REAL helpers from js/auth.js.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(name){ const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r347 changed-only push (catalog / inventory / templates / team / contracts) ──');
global._currentUser = { id: 'user-joe' };
eval(src.slice(src.indexOf('var _rowSnap ='), src.indexOf('\n', src.indexOf('var _ROW_HASH_SKIP'))).replace('var _rowSnap', 'global._rowSnap').replace('var _ROW_HASH_SKIP', 'global._ROW_HASH_SKIP'));
['_rowHash','_rowSynced','_rowDirty','_catalogRow','_templateRow','_teamRow','_inventoryRow','_contractRow'].forEach(n => eval('global.' + n + '=' + grab(n).replace(/^function \w+/, 'function')));

// catalog item as the pull maps it (no msrp column value, default price mode)
const pulled = { id:'c1', name:'Cat6 cable', desc:'1000 ft', cat:'Cable', unit:'box', mc:120, lh:0.5, cost:120, hours:0.5, notes:null, active:true,
  itemType:'stock', tracked:true, part:'C6', partNum:'C6', barcode:'', manufacturer:'', mfrPart:'', vendor:'', photoUrl:'', returnable:false,
  locations:{ shop: 4 }, minQty:2, reorderQty:0, reorderMax:0, locPars:{}, bins:{}, serialized:false, purchaseUnit:'', conversionFactor:1, kitComponents:[], photos:[], msrp:null, priceMode:'cost' };
_rowSynced('catalog', 'c1', _catalogRow(pulled, 'c1'));
ok('a pulled, untouched catalog row is NOT re-sent', !_rowDirty('catalog', 'c1', _catalogRow(pulled, 'c1')));
const edited = Object.assign({}, pulled, { locations: { shop: 3 } });
ok('a real edit (stock 4 → 3) IS sent', _rowDirty('catalog', 'c1', _catalogRow(edited, 'c1')));
ok('a brand-new row (no baseline) IS sent', _rowDirty('catalog', 'c-new', _catalogRow(Object.assign({}, pulled, { id:'c-new' }), 'c-new')));
// failed upsert: baseline not moved → still dirty next cycle; success: moves → clean
ok('after a FAILED save the edit is still pending (retried next cycle)', _rowDirty('catalog', 'c1', _catalogRow(edited, 'c1')));
_rowSynced('catalog', 'c1', _catalogRow(edited, 'c1'));
ok('after a SUCCESSFUL save it is clean', !_rowDirty('catalog', 'c1', _catalogRow(edited, 'c1')));
// stale tab: this device holds the OLD stock (4) while the cloud (pull) now says 3 → after the pull, NOT re-sent
_rowSynced('catalog', 'c2', _catalogRow(Object.assign({}, pulled, { id:'c2', locations:{ shop: 3 } }), 'c2'));
ok('stale-tab case: after a pull, an untouched row is never pushed back over the newer cloud value', !_rowDirty('catalog', 'c2', _catalogRow(Object.assign({}, pulled, { id:'c2', locations:{ shop: 3 } }), 'c2')));
// created_by differs by who sends — not a change
const inv = { id:'c1', name:'Cat6 cable', cat:'Cable', partNum:'C6', barcode:'', returnable:false, locations:{ shop: 3 }, qty:3, minQty:2, cost:120, notes:'' };
_rowSynced('inventory', 'c1', _inventoryRow(inv));
global._currentUser = { id: 'user-dawn' };
ok('the same row sent by another person (created_by differs) is NOT a change', !_rowDirty('inventory', 'c1', _inventoryRow(inv)));
// team: a row lacking "rate" stays comparable (no default 65 sneaking in)
const tm = { id:'t1', name:'Ernie', role:'lead_tech', phone:'', email:'', hireDate:'', showVacation:false, showPTO:false, active:true, smsEnabled:true };
_rowSynced('team', 't1', _teamRow(tm, 't1'));
ok('team row without a rate is stable (no forced 65)', !_rowDirty('team', 't1', _teamRow(tm, 't1')) && !('rate' in _teamRow(tm, 't1')));
// contract with no createdAt: the generated timestamp must not make it look changed every cycle
const ctr = { id:'k1', number:'CT-1', status:'draft' };
_rowSynced('contracts', 'k1', _contractRow(ctr));
ok('contract without createdAt is stable across cycles', !_rowDirty('contracts', 'k1', _contractRow(ctr)));

// wiring: every one of the five loops checks dirty before sending and records success; every pull records the baseline
const loops = [ ["catalog", /var _catRow = _catalogRow\(item, itemId\);\s*if \(!_rowDirty\('catalog', itemId, _catRow\)\) continue;[\s\S]{0,200}_rowSynced\('catalog', itemId, _catRow\)/],
  ["templates", /if \(!_rowDirty\('templates', tId, _tRow\)\) continue;[\s\S]{0,200}_rowSynced\('templates', tId, _tRow\)/],
  ["team", /if \(!_rowDirty\('team', tmId, _tmRow\)\) continue;[\s\S]{0,400}else _rowSynced\('team', tmId, _tmRow\)/],
  ["inventory", /if \(!_rowDirty\('inventory', inv\.id, _invMRow\)\) continue;[\s\S]{0,250}_rowSynced\('inventory', inv\.id, _invMRow\)/],
  ["contracts", /if \(!_rowDirty\('contracts', ctr\.id, _ctrRow\)\) continue;[\s\S]{0,250}_rowSynced\('contracts', ctr\.id, _ctrRow\)/] ];
loops.forEach(([t, re]) => ok('push loop skips unchanged + records success: ' + t, re.test(src)));
ok('pulls record baselines for catalog + inventory mirror, templates, team, contracts',
  /_rowSynced\('catalog', it\.id, _catalogRow\(it, it\.id\)\)/.test(src) && /_rowSynced\('inventory', iv\.id, _inventoryRow\(iv\)\)/.test(src) &&
  /_rowSynced\('templates', t\.id, _templateRow\(t, t\.id\)\)/.test(src) && /_rowSynced\('team', m\.id, _teamRow\(m, m\.id\)\)/.test(src) && /_rowSynced\('contracts', m\.id, _contractRow\(m\)\)/.test(src));
ok('no leftover full-table upsert for these tables', !/_sb\.from\('catalog'\)\.upsert\(\{\s*id: itemId/.test(src) && !/_sb\.from\('inventory'\)\.upsert\(\{\s*id:\s+inv\.id/.test(src));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
