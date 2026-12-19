// r422 — inventory + the price catalog enforced in the database (Addendum 4 rule 98). Offline: the database's role lists
// equal PERM_DEFS (incl. Joe's 2026-12-07 defaults: "Edit Price Catalog" = owner + manager; scanner off for lead techs),
// stock moves / counts / prices each have one gate, the missing prod log table is created, the answer key covers it, and
// the screens follow the same switches. (SQL checks run only when the hand-run file is in the repo.)
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8').split("if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never \"saved\" on an out-of-date build */ ").join('');   // r561 old-build save stop is checked in its own test
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r422 inventory + price catalog enforced ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');
ok('Joe 12/07: "Edit Price Catalog" = owner + manager; scanner off for lead techs; no duplicate catalog switch',
   rolesOn('settings.catalog') === 'manager,owner' && rolesOn('page.scanner') === 'back_office,manager,owner' && !byKey['catalog.edit']);
ok('inventory defaults unchanged: office + PMs see, office edits, only owner adjusts counts',
   rolesOn('page.inventory') === 'back_office,manager,owner,project_manager' && rolesOn('inventory.edit') === 'back_office,manager,owner' && rolesOn('inv.adjust') === 'owner');

const sqlPath = __dirname + '/../migrations/r422-inventory-catalog-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const calls = [...sql.matchAll(/app_perm_or_default\('([a-z_.]+)',\s*array\[([^\]]*)\]/g)];
  const bad = [];
  calls.forEach(c => {
    const roles = c[2].replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    if (roles !== rolesOn(c[1])) bad.push(c[1] + ' db=' + roles + ' app=' + rolesOn(c[1]));
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 25 && !bad.length, bad.join(' | '));
  ok('the stock-adjustment log table is created where missing (prod drift)', /create table if not exists public\.inventory_adjustments/.test(sql) && /enable row level security/.test(sql));
  ok('one "who may move stock" gate: inventory page, scanner, receiving, WO parts, inventory edit, count adjust',
     /function public\.app_can_move_stock\(\)[\s\S]*page\.inventory[\s\S]*page\.scanner[\s\S]*po\.receive[\s\S]*wo\.parts_manage[\s\S]*inventory\.edit[\s\S]*inv\.adjust/.test(sql));
  ok('adjust_item_stock refuses anyone else (was: any signed-in user)', /function public\.adjust_item_stock[\s\S]*if not public\.app_can_move_stock\(\) then[\s\S]*errcode = '42501'/.test(sql));
  ok('posting counts / manual adjustments needs "Adjust / Correct Stock Counts"', /function public\.record_stock_adjustment[\s\S]*app_perm_or_default\('inv\.adjust', array\['owner'\]\)[\s\S]*errcode = '42501'/.test(sql));
  ok('the catalog is read only by people whose work uses it (techs don\'t)', /"catalog: read" on public\.catalog for select to authenticated using \( \(select app_can_see_catalog\(\)\) \)/.test(sql) && !/catalog: all can read" on public\.catalog for select/.test(sql.replace(/drop policy if exists "catalog: all can read"/, '')));
  ok('prices, costs and removing an item need "Edit Price Catalog"; inventory editors keep stock fields only (logged)',
     /fn_catalog_price_guard[\s\S]*settings\.catalog[\s\S]*new\.default_cost := old\.default_cost[\s\S]*new\.is_active := old\.is_active[\s\S]*'catalog', new\.id::text/.test(sql) && /"catalog: delete"[\s\S]*settings\.catalog/.test(sql));
  ok('role-NAME catalog / inventory rules and open count / serial rules removed',
     ['catalog: back_office+ can write', 'inventory: back_office+ can manage', 'Auth users manage inventory', 'count_sessions authenticated all', 'item_serials authenticated all'].every(n => sql.indexOf('drop policy if exists "' + n + '"') >= 0));
  ok('check row documented', /expect: 4 \| 2 \| 2 \| 2 \| 1 \| 0 \| true \| true \| true/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

const cases = m.buildCases({});
const f = (t, a, role) => cases.find(c => c.t === t && c.a === a && c.role === role && !c.ov);
ok('techs: no catalog, no stock moves, no counts', ['lead_tech','helper_tech'].every(r => !f('catalog','select',r).expect && !f('catalog','move_stock',r).expect && !f('count_sessions','select',r).expect));
ok('managers change prices; back office and estimators don\'t (estimators still read the catalog for quotes)',
   f('catalog','catalog_price','manager').expect && !f('catalog','catalog_price','back_office').expect && !f('catalog','catalog_price','estimator').expect && f('catalog','select','estimator').expect);
ok('office + PMs move stock; only the owner posts counts by default', ['owner','manager','back_office','project_manager'].every(r => f('catalog','move_stock',r).expect) && f('catalog','adjust_count','owner').expect && !f('catalog','adjust_count','manager').expect);
ok('per person: a company can give a tech the scanner / catalog; back office can be granted prices',
   cases.find(c => c.a === 'move_stock' && c.role === 'lead_tech' && c.ov && c.ov['page.scanner']).expect === true &&
   cases.find(c => c.a === 'select' && c.t === 'catalog' && c.role === 'lead_tech' && c.ov && c.ov['page.catalog']).expect === true &&
   cases.find(c => c.a === 'catalog_price' && c.role === 'back_office' && c.ov).expect === true);

const inv = R('js/inventory.js'), q = R('js/quotes.js'), auth = R('js/auth.js');
ok('every stock move refuses before changing anything without a stock switch', /function adjustItemQty\(itemId, locId, delta\) \{\n  if \(!_invCanMoveStock\(\)\)/.test(inv) &&
   /\['page\.inventory','page\.scanner','po\.receive','wo\.parts_manage','inventory\.edit','inv\.adjust'\]/.test(inv));
ok('Price Catalog: + Add Item / Edit follow "Edit Price Catalog"; new / edit / save / delete refuse on their own',
   /var _catCanEdit = \(typeof hasPermission !== 'function'\) \|\| hasPermission\('settings\.catalog'\);/.test(q) && /\(_catCanEdit\?'<button class="cat-edit-btn"/.test(q) &&
   ['function newCatalogItem(){', 'function editCatalogItem(id){', 'function saveCatalogItem(){', 'async function delCatalogItem(id){'].every(h => { const i = q.indexOf(h); return i >= 0 && q.slice(i, i + 160).indexOf("hasPermission('settings.catalog')") > 0; }));
ok('catalog push follows the matrix, not job titles', /var _canWriteCat422 = \(typeof hasPermission === 'function'\) \? \(hasPermission\('settings\.catalog'\) \|\| hasPermission\('inventory\.edit'\)\)/.test(auth) &&
   /for \(var item of \(_canWriteCat422 \? \(DB\.catalog \|\| \[\]\) : \[\]\)\)/.test(auth));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
