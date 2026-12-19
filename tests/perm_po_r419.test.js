// r419 — purchase orders + vendors enforced in the database (Addendum 4 rule 95). Offline: the database's role lists equal
// PERM_DEFS, the approval / vendor guards and child-row rules are what was verified on staging, the answer key covers
// approval, another company, the assigned tech's packing-slip view and vendors, and the screen follows the matrix (no
// role-name checks). (SQL checks run only when the hand-run file is in the repo — the deploy zip and CI don't carry *.sql.)
'use strict';
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8').split("if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never \"saved\" on an out-of-date build */ ").join('');   // r561 old-build save stop is checked in its own test
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r419 POs + vendors enforced ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');

ok('matrix: POs office; delete + approve owner/manager; vendors edit office, delete owner/manager',
   rolesOn('page.purchaseorders') === 'back_office,manager,owner' && rolesOn('po.create') === 'back_office,manager,owner' &&
   rolesOn('po.delete') === 'manager,owner' && rolesOn('po.approve') === 'manager,owner' &&
   rolesOn('vendor.edit') === 'back_office,manager,owner' && rolesOn('vendor.delete') === 'manager,owner');

const sqlPath = __dirname + '/../migrations/r419-pos-vendors-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const calls = [...sql.matchAll(/app_perm_or_default\('([a-z_.]+)',\s*array\[([^\]]*)\]/g)];
  const bad = [];
  calls.forEach(c => {
    const roles = c[2].replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    const want = c[1] === 'scope.edit_other_co' ? 'owner' : rolesOn(c[1]);
    if (roles !== want) bad.push(c[1] + ' db=' + roles + ' app=' + want);
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 30 && !bad.length, bad.join(' | '));
  ok('open rules and role-NAME rules removed (both DBs\' names)', /drop policy if exists "Auth users manage purchase_orders"/.test(sql) && /drop policy if exists "probid restrict delete purchase_orders"/.test(sql) &&
     /drop policy if exists "po_receipts_active"/.test(sql) && /drop policy if exists "po_receipts_all"/.test(sql) && /drop policy if exists "po_attachments_active"/.test(sql) && /drop policy if exists "po_attachments_all"/.test(sql) &&
     /drop policy if exists "vendors_upd_office"/.test(sql) && /drop policy if exists "vendors_del_office"/.test(sql));
  ok('an upsert of an existing PO / vendor is judged by the edit rule', /po_row_exists\(id\)/.test(sql) && /vendor_row_exists\(id\)/.test(sql));
  ok('own-only / customer scope through the PO\'s work order', /exists \(select 1 from public\.work_orders w where w\.id = purchase_orders\.wo_id\)/.test(sql) && /not \(select app_restricted\('scope\.own_only'\)\)/.test(sql));
  ok('a tech with packing slips sees only POs on WOs assigned to him', /po\.attach_field[\s\S]{0,260}w\.assigned_tech_ids @> array\[\(select auth\.uid\(\)::text\)\] or w\.assigned_techs @> array\[\(select app_my_name\(\)\)\]/.test(sql));
  ok('receiving counts as changing a PO (edit OR receive) — PO and lines', (sql.match(/po\.receive/g) || []).length >= 6);
  ok('deleted POs can\'t come back (tombstone + block re-insert)', /trg_po_tombstone after delete on public\.purchase_orders/.test(sql) && /trg_po_block_resurrect before insert on public\.purchase_orders/.test(sql));
  ok('approval guard: approved / by / at / needs-approval kept without po.approve, logged', /fn_po_approval_guard/.test(sql) && /new\.approved := old\.approved; new\.approved_by_name := old\.approved_by_name;/.test(sql) && /new\.approval_required := old\.approval_required/.test(sql) && /'purchase_order', new\.id/.test(sql));
  ok('receipts: record = po.receive, correct = po.correct_receiving', /"po_receipts: insert"[\s\S]*po\.receive/.test(sql) && /"po_receipts: update"[\s\S]*po\.correct_receiving/.test(sql));
  ok('packing slips: a tech adds his own; reads own uploads; office reviews unmatched slips', /kind = 'packing_slip' and \(select app_perm_or_default\('po\.attach_field'/.test(sql) && /uploaded_by = \(select app_my_name\(\)\)/.test(sql) && /coalesce\(po_id,''\) = '' and \(select app_perm_or_default\('po\.review_slips'/.test(sql));
  ok('vendors: read only by people whose work uses vendor pickers (not techs); off/on needs vendor.delete; details vendor.edit; logged', /"vendors: read" on public\.vendors for select to authenticated using \(\n  \(select current_app_role\(\)\) = 'owner'\n  or \(select app_perm_or_default\('page\.vendors'/.test(sql) && !/vendors for select to authenticated using \(true\)/.test(sql) &&
     /new\.is_active is distinct from old\.is_active and not app_perm_or_default\('vendor\.delete'/.test(sql) && /'vendor', new\.id/.test(sql));
  ok('guards let server functions through (run as the caller)', (sql.match(/if current_user <> 'authenticated' or auth\.uid\(\) is null then return new/g) || []).length === 2);
  ok('speed: po_id / wo_id indexes + active-user check once per query', /idx_purchase_orders_wo/.test(sql) && /idx_po_line_items_po/.test(sql) && /alter policy active_users_only on public\.%I using \(\(select is_active_user\(\)\)\)/.test(sql));
  ok('check row documented', /expect: 4 \| 4 \| 4 \| 4 \| 4 \| 0 \| 4/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

// answer key
const cases = m.buildCases({});
const f = (t, a, role, extra) => cases.find(c => c.t === t && c.a === a && c.role === role && !c.ov && !!c.assigned === !!(extra && extra.assigned) && (c.co || null) === ((extra && extra.co) || null));
ok('back office edits and receives POs but cannot approve or delete', f('purchase_orders','update','back_office').expect && f('po_receipts','insert','back_office').expect && !f('purchase_orders','approve_status','back_office').expect && !f('purchase_orders','delete','back_office').expect);
ok('owner and manager approve + delete', f('purchase_orders','approve_status','manager').expect && f('purchase_orders','delete','manager').expect);
ok('techs and estimators see no POs — except a tech on his assigned WO', !f('purchase_orders','select','lead_tech').expect && !f('purchase_orders','select','estimator').expect && f('purchase_orders','select','lead_tech',{assigned:true}).expect && !f('purchase_orders','select','estimator',{assigned:true}).expect);
ok('techs can still add packing slips', f('po_attachments','insert','helper_tech').expect && f('po_attachments','insert','lead_tech').expect && !f('po_attachments','update','helper_tech').expect);
ok('another company\'s PO: owner only', f('purchase_orders','select','owner',{co:'DCC'}).expect && !f('purchase_orders','select','manager',{co:'DCC'}).expect);
ok('vendors: office, estimators + PMs read; techs don\'t; back office edits but cannot delete', ['estimator','back_office','project_manager'].every(r => f('vendors','select',r).expect) && !f('vendors','select','lead_tech').expect && !f('vendors','select','helper_tech').expect && f('vendors','vendor_rename','back_office').expect && !f('vendors','vendor_off','back_office').expect && f('vendors','vendor_off','manager').expect);
ok('per person: back office granted approve/delete can; manager switched off vendor delete cannot; a tech switched off slips cannot',
   cases.find(c => c.a === 'approve_status' && c.role === 'back_office' && c.ov).expect === true &&
   cases.find(c => c.t === 'purchase_orders' && c.a === 'delete' && c.role === 'back_office' && c.ov).expect === true &&
   cases.find(c => c.a === 'vendor_off' && c.role === 'manager' && c.ov).expect === false &&
   cases.find(c => c.t === 'po_attachments' && c.a === 'insert' && c.ov).expect === false);

// screen
const po = R('js/purchaseorders.js');
ok('no role-name checks left on PO delete / attachments', !/_canDeleteOfficeRecords/.test(po));
ok('PO ✕ and deletePO follow po.delete', /\(_poCan\('po\.delete'\)\?'<button class="btn btn-danger btn-sm" onclick="deletePO\(/.test(po) && /async function deletePO\(id\) \{\n  if \(!_poCan\('po\.delete'\)\)/.test(po));
ok('new PO needs po.create, changing one needs po.edit', /if\(!_poCurrentId \? !_poCan\('po\.create'\) : \(typeof _canEditPO==='function' && !_canEditPO\(\)\)\)/.test(po));
ok('vendor Edit / + PO / Del / + Add Vendor follow vendor.edit / po.create / vendor.delete, and the functions refuse',
   /\(_poCan\('vendor\.edit'\)\?'<button[^']*editVendor/.test(po) && /\(_poCan\('vendor\.delete'\)\?'<button[^']*deleteVendor/.test(po) && /\(_poCan\('po\.create'\)\?'<button[^']*newPOForVendor/.test(po) &&
   po.indexOf('#page-vendors [onclick="openNewVendor()"]') > 0 &&
   /function openNewVendor\(\) \{\n  if \(!_poCan\('vendor\.edit'\)\)/.test(po) && /async function saveVendor\(\) \{\n  if \(!_poCan\('vendor\.edit'\)\)/.test(po) && /async function deleteVendor\(id\) \{\n  if \(!_poCan\('vendor\.delete'\)\)/.test(po));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
