// r415 — permissions done right (MAP-permissions-done-right-view-edit-per-module-db-enforced-2026-12-06).
// The ANSWER KEY for the database permission check. Everything here is derived from PERM_DEFS in js/dispatch.js
// (+ the company's saved Settings → Permissions changes), so the app and the check can never disagree about the rules.
// Each module table maps view / create / edit / delete to the matrix key(s) that govern it. tests/perm_audit.js sends the
// cases to the staging-only database function perm_audit(), which tries every action AS each kind of user through the
// real row-level security, rolls everything back, and reports what was allowed.
'use strict';
const fs = require('fs');
const path = require('path');

const ROLES = ['owner', 'manager', 'back_office', 'estimator', 'project_manager', 'lead_tech', 'helper_tech'];

function loadPermDefs(){
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'dispatch.js'), 'utf8');
  const start = src.indexOf('var PERM_DEFS = [');
  const end = src.indexOf('\n];', start);
  const defs = new Function('return ' + src.slice(start + 'var PERM_DEFS = '.length, end + 2))();
  const rm = src.match(/var RESTRICTION_PERMS = (\[[^\]]*\]);/);
  const restrictions = rm ? new Function('return ' + rm[1])() : [];
  return { defs, restrictions };
}

// Same rule as getPermMatrix() + hasPermission() in js/dispatch.js: owners hold every capability (restrictions follow the
// matrix); a saved Settings → Permissions value wins over the default; a per-person override wins over both (not owner).
function makeEff(defs, restrictions, saved, ov){
  const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
  saved = saved || {}; ov = ov || {};
  return function eff(key, role){
    const d = byKey[key];
    if (!d) throw new Error('perm_audit_map: unknown key ' + key);
    const isRestriction = restrictions.indexOf(key) >= 0;
    if (role !== 'owner' && Object.prototype.hasOwnProperty.call(ov, key)) return ov[key] === true;
    if (role === 'owner' && !isRestriction) return true;
    if (d.fixed) return !!d.defaults[role];
    if (saved[key] && saved[key][role] !== undefined) return !!saved[key][role];
    return !!d.defaults[role];
  };
}

// Module tables → which key(s) decide each action. A function gets (eff, role). 'skip' = not an app path (e.g. quotes are
// soft-deleted through soft_delete_quote, never hard-deleted).
const K = k => (eff, r) => eff(k, r);
const ANY = (...ks) => (eff, r) => ks.some(k => eff(k, r));
const ALL = (...ks) => (eff, r) => ks.every(k => eff(k, r));
const V_SEE = ANY('page.vendors', 'page.purchaseorders', 'rfq.manage', 'wo.parts_manage', 'page.inventory', 'inventory.edit');
const STOCK = ANY('page.inventory', 'page.scanner', 'po.receive', 'wo.parts_manage', 'inventory.edit', 'inv.adjust');
const CAT_SEE = (e, r) => r === 'owner' || ANY('page.catalog', 'quote.create', 'settings.catalog', 'page.purchaseorders', 'rfq.manage')(e, r) || STOCK(e, r);
const PO_CHG = (eff, r) => eff('page.purchaseorders', r) && (eff('po.edit', r) || eff('po.receive', r));
const WO_ALL = (eff, r) => eff('page.workorders', r) && !eff('wo.view_assigned_only', r);   // sees every WO, not just assigned
const SEE = k => (eff, r) => eff(k, r) && WO_ALL(eff, r);
// r435: reading customers / contacts / quotes also follows the EDIT key (someone granted edit alone can see what they edit);
// a tech also reads the customer + contacts of work orders assigned to him (proved by a separate DB test, not a case here).
const MAP = {
  customers:           { module: 'Customers',        select: ANY('cust.view', 'cust.edit'),  insert: K('cust.edit'),    update: K('cust.edit'),    delete: 'skip' },   // hidden (soft delete), never hard-deleted
  contacts:            { module: 'Customers',        select: ANY('cust.view', 'contact.edit'),  insert: K('contact.edit'), update: K('contact.edit'), delete: 'skip' },   // hidden (soft delete), never hard-deleted
  quotes:              { module: 'Quotes',           select: ANY('quote.view', 'quote.create'), insert: K('quote.create'), update: K('quote.create'), delete: 'skip' },
  quote_line_items:    { module: 'Quotes',           select: ANY('quote.view', 'quote.create'), insert: K('quote.create'), update: K('quote.create'), delete: K('quote.create') },
  // r416: editing / deleting an existing WO (or a child of one) also needs to SEE it — a person limited to assigned WOs
  // can only change the ones they're on (rows here are unassigned; assigned cases are in WO_EXTRA below).
  work_orders:         { module: 'Work orders',      select: WO_ALL, select_assigned: K('page.workorders'), insert: K('wo.create'), update: SEE('wo.edit'), delete: SEE('wo.delete') },
  wo_labor:            { module: 'Work orders',      select: WO_ALL, insert: SEE('wo.edit'),         update: SEE('wo.edit'),         delete: SEE('wo.edit') },
  wo_expenses:         { module: 'Work orders',      select: WO_ALL, insert: SEE('wo.edit'),         update: SEE('wo.edit'),         delete: SEE('wo.edit') },
  wo_parts:            { module: 'Work orders',      select: WO_ALL, insert: SEE('wo.parts_manage'), update: SEE('wo.parts_manage'), delete: SEE('wo.parts_manage') },
  wo_checklist:        { module: 'Work orders',      select: WO_ALL, insert: SEE('wo.edit'),         update: SEE('wo.edit'),         delete: SEE('wo.edit') },
  wo_field_logs:       { module: 'Work orders',      select: WO_ALL, insert: SEE('wo.edit'),         update: SEE('wo.edit'),         delete: SEE('wo.edit') },
  // r418: changing an invoice also needs to SEE it (Postgres reads the row first).
  app_invoices:        { module: 'Invoices',         select: K('page.invoices'), insert: K('invoice.edit'), update: ALL('page.invoices', 'invoice.edit'), delete: ALL('page.invoices', 'invoice.void') },
  invoice_payments:    { module: 'Invoices',         select: K('page.invoices'), insert: ALL('page.invoices', 'invoice.edit'), update: ALL('page.invoices', 'invoice.void'), delete: ALL('page.invoices', 'invoice.void') },
  // r419: changing a PO (or its lines) = "Edit" OR "Receive" (receiving updates quantities + status), and you must see it.
  purchase_orders:     { module: 'Purchase orders',  select: K('page.purchaseorders'), insert: K('po.create'), update: PO_CHG, delete: ALL('page.purchaseorders', 'po.delete') },
  po_line_items:       { module: 'Purchase orders',  select: K('page.purchaseorders'), insert: PO_CHG, update: PO_CHG, delete: PO_CHG },
  po_receipts:         { module: 'Purchase orders',  select: K('page.purchaseorders'), insert: ALL('page.purchaseorders', 'po.receive'), update: ALL('page.purchaseorders', 'po.correct_receiving'), delete: ALL('page.purchaseorders', 'po.correct_receiving') },
  // packing slips: a tech with "Submit PO Packing Slips" may add one; the office matches / reviews it
  po_attachments:      { module: 'Purchase orders',  select: K('page.purchaseorders'), insert: ANY('po.attach_field', 'po.edit'), update: (e, r) => e('page.purchaseorders', r) && (e('po.review_slips', r) || e('po.edit', r)), delete: ALL('page.purchaseorders', 'po.delete') },
  // vendors: read by anyone whose work uses the vendor pickers (Vendors page, POs, RFQs, WO parts, inventory) — not techs (Joe 12/07).
  vendors:             { module: 'Vendors',          select: V_SEE, insert: K('vendor.edit'), update: (e, r) => V_SEE(e, r) && (e('vendor.edit', r) || e('vendor.delete', r)), delete: (e, r) => V_SEE(e, r) && e('vendor.delete', r) },
  // r421: changing / deleting needs to SEE it too (Postgres reads the row first)
  contracts:           { module: 'Legal contracts',  select: K('page.contracts'), insert: K('contract.edit'), update: ALL('page.contracts', 'contract.edit'), delete: ALL('page.contracts', 'contract.delete') },
  recurring_contracts: { module: 'Managed services', select: K('page.recurring'), insert: K('ms.edit'),       update: ALL('page.recurring', 'ms.edit'),       delete: ALL('page.recurring', 'ms.delete') },
  recurring_invoices:  { module: 'Managed services', select: K('page.recurring'), insert: K('ms.edit'),       update: ALL('page.recurring', 'ms.edit'),       delete: ALL('page.recurring', 'ms.delete') },
  // r432 — the audit log: reading is office-only (audit.view); every active person may write their own lines.
  probid_audit:        { module: 'Audit log',        select: K('audit.view'),  insert: () => true },
  // r454 — the staff list: everyone reads it (names for pick lists); adding / changing staff needs Manage Team / Users.
  // (Hard delete is blocked for everyone by trg_block_hard_delete; a roster ROLE change also needs an owner — guard, not policy.)
  team:                { module: 'Staff list',       select: () => true,       insert: K('settings.team'), update: K('settings.team') },
  // r422: stock lives on the catalog; the inventory table is a mirror written by whoever moves stock
  inventory:           { module: 'Inventory',        select: STOCK, insert: STOCK, update: STOCK, delete: STOCK },
  catalog:             { module: 'Inventory',        select: CAT_SEE, insert: ANY('settings.catalog', 'inventory.edit', 'wo.parts_manage'), update: (e, r) => CAT_SEE(e, r) && (e('settings.catalog', r) || e('inventory.edit', r)), delete: (e, r) => CAT_SEE(e, r) && e('settings.catalog', r) },
  count_sessions:      { module: 'Inventory',        select: K('page.inventory'), insert: K('page.inventory'), update: K('page.inventory'), delete: K('page.inventory') },
  item_serials:        { module: 'Inventory',        select: STOCK, insert: STOCK, update: STOCK, delete: STOCK },
  inventory_locations: { module: 'Inventory',        select: () => true, insert: K('inventory.edit'), update: K('inventory.edit'), delete: 'skip' },
  // r424 — time. These rows belong to ANOTHER person (the owner login); a person's own rows + the team shifts a lead
  // clocks are in TIME_EXTRA below. The office corrects; a lead may write a teammate's time (crew clock).
  time_entries:        { module: 'Time',             select: K('time.viewall'), insert: ANY('time.clockteam', 'time.correct'), update: K('time.correct'), delete: K('time.correct') },
  app_work_days:       { module: 'Time',             select: K('time.viewall'), insert: K('time.correct'), update: K('time.correct'), delete: K('time.correct') },
  clock_sessions:      { module: 'Time',             select: ANY('time.viewall', 'time.clockteam'), insert: K('time.correct'), update: K('time.correct'), delete: K('time.correct') },
  time_events:         { module: 'Time',             select: ANY('time.viewall', 'time.clockteam'), insert: K('time.correct'), update: K('time.correct'), delete: K('time.correct') },
  time_off_requests:   { module: 'Time off',         select: ANY('leave.approve', 'time.viewall'), insert: K('leave.approve'), update: K('leave.approve'), delete: K('leave.approve') },
  per_diem:            { module: 'Per diem',         select: K('page.perdiem'), insert: K('page.perdiem'), update: K('page.perdiem'), delete: K('page.perdiem') },
  per_diem_payments:   { module: 'Per diem',         select: K('page.perdiem'), insert: K('page.perdiem'), update: K('page.perdiem'), delete: K('page.perdiem') },
};
const ALWAYS = () => true;
const ACTIONS = ['select', 'select_assigned', 'insert', 'update', 'delete'];

// Per-person switches: one GRANT to a helper tech and one DENY to a manager per module — proves the database honours the
// individual on/off, not just the role.
// r416 — work orders: jobs the person is ASSIGNED to (field work), the field-only guard, and another company's WO.
const WO_SEE = (eff, r) => eff('page.workorders', r);   // an assigned WO is visible with the page key
const FIELD = (eff, r) => eff('wo.status_field', r) || eff('wo.field', r);
const WO_EXTRA = [
  { t: 'work_orders',  a: 'update',        assigned: true, rule: (e, r) => WO_SEE(e, r) && (e('wo.edit', r) || FIELD(e, r)) },
  { t: 'work_orders',  a: 'guard_desc',    assigned: true, rule: (e, r) => WO_SEE(e, r) && !e('wo.edit', r) && FIELD(e, r) },   // true = detail change kept out
  { t: 'work_orders',  a: 'status_field',  assigned: true, rule: (e, r) => WO_SEE(e, r) && (e('wo.edit', r) || e('wo.status_field', r)) },
  { t: 'work_orders',  a: 'status_office', assigned: true, rule: (e, r) => WO_SEE(e, r) && e('wo.edit', r) },
  { t: 'work_orders',  a: 'select',        co: 'DCC',      rule: (e, r) => r === 'owner' },   // another company's WO, no shared customer
  { t: 'wo_checklist', a: 'insert',        assigned: true, rule: (e, r) => WO_SEE(e, r) && (e('wo.edit', r) || e('wo.field', r)) },
  { t: 'wo_field_logs',a: 'insert',        assigned: true, rule: (e, r) => WO_SEE(e, r) && (e('wo.edit', r) || e('wo.field', r)) },
  { t: 'wo_expenses',  a: 'insert',        assigned: true, rule: (e, r) => WO_SEE(e, r) && (e('wo.edit', r) || e('wo.expense_own', r)) },   // Joe: techs add their own job expenses
  { t: 'wo_parts',     a: 'insert',        assigned: true, rule: (e, r) => WO_SEE(e, r) && e('wo.parts_manage', r) },
  // r418 — invoices: voiding / restoring needs "Void Invoices" (the guard keeps the invoice as it was otherwise),
  // and another company's invoice (no shared customer) is the owner's only.
  { t: 'app_invoices', a: 'void_status',   rule: (e, r) => e('page.invoices', r) && e('invoice.edit', r) && e('invoice.void', r) },
  { t: 'app_invoices', a: 'unvoid_status', rule: (e, r) => e('page.invoices', r) && e('invoice.edit', r) && e('invoice.void', r) },
  { t: 'app_invoices', a: 'select',        co: 'DCC', rule: (e, r) => r === 'owner' },
  // r419 — POs: approving needs "Approve Purchase Orders" (guard keeps it otherwise); another company's PO is the owner's;
  // a tech with "Submit PO Packing Slips" sees the POs on work orders he is assigned to (to pick one for a slip).
  { t: 'purchase_orders', a: 'approve_status', rule: (e, r) => PO_CHG(e, r) && e('po.approve', r) },
  { t: 'purchase_orders', a: 'select', co: 'DCC', rule: (e, r) => r === 'owner' },
  { t: 'purchase_orders', a: 'select', assigned: true, rule: (e, r) => e('page.purchaseorders', r) || (e('po.attach_field', r) && e('page.workorders', r)) },
  { t: 'vendors',      a: 'vendor_off',    rule: (e, r) => V_SEE(e, r) && e('vendor.delete', r) },
  { t: 'vendors',      a: 'vendor_rename', rule: (e, r) => V_SEE(e, r) && e('vendor.edit', r) },
  // r421 — another company's contract / managed-service contract is the owner's; running billing needs the page AND "Edit Managed Services"
  { t: 'contracts',           a: 'select', co: 'DCC', rule: (e, r) => r === 'owner' },
  { t: 'recurring_contracts', a: 'select', co: 'DCC', rule: (e, r) => r === 'owner' },
  { t: 'recurring_contracts', a: 'can_bill', rule: (e, r) => e('page.recurring', r) && e('ms.edit', r) },
  // r422 — moving stock (scanner / receiving / WO issue), posting counts + manual adjustments, and prices
  { t: 'catalog', a: 'move_stock',    rule: (e, r) => STOCK(e, r) },
  { t: 'catalog', a: 'adjust_count',  rule: (e, r) => e('inv.adjust', r) },
  { t: 'catalog', a: 'catalog_price', rule: (e, r) => CAT_SEE(e, r) && e('settings.catalog', r) },
  // r424 — time (Joe 12/07): your own time is yours to see; saved times are changed by the office ("Edit Time Corrections");
  // a lead ("Clock Team In / Out") sees live status + the shifts HE clocks, closes an open one, rebuilds today's manual day;
  // a locked day needs Edit Time Corrections, a processed (sealed) day needs "Unlock Processed Payroll".
  { t: 'time_entries', a: 'select',       assigned: true, rule: ALWAYS },
  { t: 'time_entries', a: 'insert',       assigned: true, rule: ANY('time.correct', 'time.clockteam', 'time.clock') },                 // own clock line
  { t: 'time_entries', a: 'insert',       assigned: true, manual: true, rule: ANY('time.correct', 'time.clockteam') },                  // own manual hours
  { t: 'time_entries', a: 'times_change', assigned: true, rule: ALWAYS },                                                               // own clock line, still open
  { t: 'time_entries', a: 'times_change', assigned: true, manual: true, closed: true, rule: K('time.correct') },                        // a saved manual entry
  { t: 'time_entries', a: 'select',       added: true, rule: ANY('time.viewall', 'time.clockteam') },                                   // a shift I clocked for a teammate
  { t: 'time_entries', a: 'times_change', added: true, manual: true, rule: ANY('time.correct', 'time.clockteam') },                     // close it at clock-out
  { t: 'time_entries', a: 'times_change', added: true, manual: true, closed: true, rule: K('time.correct') },                           // once closed it's the office's
  { t: 'time_entries', a: 'times_change', assigned: true, state: 'locked', rule: K('time.correct') },
  { t: 'time_entries', a: 'times_change', assigned: true, state: 'sealed', rule: K('payroll.unlock') },
  { t: 'time_entries', a: 'insert',       assigned: true, state: 'sealed', rule: K('payroll.unlock') },
  { t: 'app_work_days', a: 'select',         assigned: true, rule: ALWAYS },
  { t: 'app_work_days', a: 'insert',         assigned: true, rule: ANY('time.correct', 'time.clock') },
  { t: 'app_work_days', a: 'minutes_change', assigned: true, rule: K('time.correct') },
  { t: 'app_work_days', a: 'approve_day',    assigned: true, rule: K('time.correct') },
  { t: 'app_work_days', a: 'select',         manual: true, rule: ANY('time.viewall', 'time.clockteam') },                               // a teammate's manual day, today
  { t: 'app_work_days', a: 'minutes_change', manual: true, rule: ANY('time.correct', 'time.clockteam') },                               // crew clock rebuilds it
  { t: 'app_work_days', a: 'minutes_change', manual: true, state: 'sealed', rule: K('payroll.unlock') },
  { t: 'clock_sessions', a: 'select', assigned: true, rule: ALWAYS },
  { t: 'clock_sessions', a: 'insert', assigned: true, rule: ANY('time.clock', 'time.correct') },
  { t: 'clock_sessions', a: 'update', assigned: true, rule: ALWAYS },
  { t: 'time_events',    a: 'select', assigned: true, rule: ALWAYS },
  { t: 'time_events',    a: 'insert', assigned: true, rule: ANY('time.clock', 'time.correct') },
  { t: 'time_off_requests', a: 'select',              assigned: true, rule: ALWAYS },
  { t: 'time_off_requests', a: 'insert',              assigned: true, rule: ANY('leave.request', 'leave.approve') },
  { t: 'time_off_requests', a: 'update',              assigned: true, rule: ALWAYS },                                                   // own, still pending
  { t: 'time_off_requests', a: 'tor_approve',         assigned: true, rule: K('leave.approve') },
  { t: 'time_off_requests', a: 'tor_insert_approved', assigned: true, rule: K('leave.approve') },
  { t: 'per_diem',          a: 'select',              assigned: true, rule: K('page.perdiem') },
  // another person's row that carries MY login id (prod: imports + office manual entries) is still theirs — "mine" = the person name
  { t: 'time_entries',  a: 'select',         stamped: true, rule: K('time.viewall') },
  { t: 'time_entries',  a: 'update',         stamped: true, rule: K('time.correct') },
  { t: 'app_work_days', a: 'select',         stamped: true, rule: K('time.viewall') },
  // r425 — the shared log table (app_collections). 'coll' = which log; rows are another person's unless assigned (= mine, by name).
  { t: 'app_collections', a: 'select',       coll: 'lunchFlags', rule: ANY('time.approveflag', 'time.viewall') },
  { t: 'app_collections', a: 'select',       coll: 'lunchFlags', assigned: true, rule: ALWAYS },
  { t: 'app_collections', a: 'insert',       coll: 'lunchFlags', assigned: true, rule: ANY('time.approveflag', 'time.clock') },
  { t: 'app_collections', a: 'insert',       coll: 'lunchFlags', rule: K('time.approveflag') },
  { t: 'app_collections', a: 'update',       coll: 'lunchFlags', assigned: true, rule: ALWAYS },                                  // add my reason
  { t: 'app_collections', a: 'flag_resolve', coll: 'lunchFlags', rule: K('time.approveflag') },
  { t: 'app_collections', a: 'flag_resolve', coll: 'lunchFlags', assigned: true, rule: (e, r) => r === 'owner' },              // never your own (owner excepted)
  { t: 'app_collections', a: 'select',       coll: 'absences', rule: K('absence.view') },
  { t: 'app_collections', a: 'select',       coll: 'absences', assigned: true, rule: ALWAYS },
  { t: 'app_collections', a: 'insert',       coll: 'absences', assigned: true, rule: ANY('leave.request', 'leave.approve') },
  { t: 'app_collections', a: 'insert',       coll: 'absences', rule: K('leave.approve') },                                      // report for someone else
  { t: 'app_collections', a: 'update',       coll: 'absences', assigned: true, rule: ALWAYS },
  { t: 'app_collections', a: 'abs_status',   coll: 'absences', assigned: true, rule: K('leave.approve') },
  { t: 'app_collections', a: 'abs_status',   coll: 'absences', rule: K('leave.approve') },
  { t: 'app_collections', a: 'select',       coll: 'payrollLog', rule: ANY('payroll.view', 'time.correct', 'time.viewall') },
  { t: 'app_collections', a: 'select',       coll: 'payrollLog', assigned: true, rule: ALWAYS },
  { t: 'app_collections', a: 'insert',       coll: 'payrollLog', rule: ANY('payroll.process', 'payroll.unlock') },
  { t: 'app_collections', a: 'update',       coll: 'payrollLog', rule: ANY('payroll.process', 'payroll.unlock') },
  { t: 'app_collections', a: 'coll_retire',  coll: 'payrollLog', rule: K('payroll.unlock') },                                   // reopen a processed period
  { t: 'app_collections', a: 'select',       coll: 'leaveForfeiture', rule: ANY('payroll.view', 'time.viewall') },
  { t: 'app_collections', a: 'insert',       coll: 'leaveForfeiture', rule: K('payroll.process') },
  { t: 'app_collections', a: 'select',       coll: 'timeCorrections', rule: K('time.correct') },
  { t: 'app_collections', a: 'insert',       coll: 'timeCorrections', rule: K('time.correct') },
  // r453 — "Forgot to clock?" requests: mine to file (always pending) and cancel; Edit Time Corrections decides
  { t: 'app_collections', a: 'select',       coll: 'clockRequests', rule: ANY('time.correct', 'time.viewall') },
  { t: 'app_collections', a: 'select',       coll: 'clockRequests', assigned: true, rule: ALWAYS },
  { t: 'app_collections', a: 'insert',       coll: 'clockRequests', assigned: true, rule: ANY('time.correct', 'time.clock') },
  { t: 'app_collections', a: 'insert',       coll: 'clockRequests', rule: K('time.correct') },
  { t: 'app_collections', a: 'update',       coll: 'clockRequests', assigned: true, rule: ALWAYS },
  { t: 'app_collections', a: 'update',       coll: 'clockRequests', rule: K('time.correct') },
  { t: 'app_collections', a: 'select',       coll: 'checkoutLog', rule: STOCK },
  { t: 'app_collections', a: 'insert',       coll: 'checkoutLog', rule: STOCK },
  { t: 'app_collections', a: 'select',       coll: 'zzUnknownLog', rule: (e, r) => r === 'owner' },                            // no rule yet → owner only
];
const TIME_FLAGS = ['assigned', 'added', 'manual', 'closed', 'state', 'stamped', 'co', 'coll'];
const sameFlags = (x, y) => TIME_FLAGS.every(f => (x[f] || undefined) === (y[f] || undefined));

const PERSON_CASES = [
  { t: 'probid_audit', a: 'select', role: 'lead_tech', ov: { 'audit.view': true } },     // r432: one tech allowed to read the audit log
  { t: 'probid_audit', a: 'select', role: 'manager',   ov: { 'audit.view': false } },
  { t: 'team', a: 'update', role: 'estimator', ov: { 'settings.team': true } },          // r454: per-person grant honoured
  { t: 'team', a: 'update', role: 'back_office', ov: { 'settings.team': false } },       // r454: per-person deny honoured
  { t: 'customers', a: 'update', role: 'helper_tech', ov: { 'cust.edit': true } },
  { t: 'customers', a: 'update', role: 'manager', ov: { 'cust.edit': false } },
  { t: 'work_orders', a: 'update', role: 'helper_tech', ov: { 'wo.edit': true } },
  { t: 'work_orders', a: 'update', role: 'manager', ov: { 'wo.edit': false } },
  { t: 'app_invoices', a: 'select', role: 'manager', ov: { 'page.invoices': false } },
  { t: 'purchase_orders', a: 'select', role: 'estimator', ov: { 'page.purchaseorders': true } },
  { t: 'purchase_orders', a: 'update', role: 'estimator', ov: { 'page.purchaseorders': true } },
  { t: 'quotes', a: 'update', role: 'helper_tech', ov: { 'quote.create': true } },
  { t: 'wo_expenses', a: 'insert', role: 'helper_tech', assigned: true, ov: { 'wo.expense_own': false } },   // r417: one tech switched off
  { t: 'app_invoices', a: 'void_status', role: 'back_office', ov: { 'invoice.void': true } },    // r418: Joe can let one office person void
  { t: 'app_invoices', a: 'void_status', role: 'manager', ov: { 'invoice.void': false } },
  { t: 'app_invoices', a: 'update', role: 'back_office', ov: { 'invoice.edit': false } },
  { t: 'invoice_payments', a: 'insert', role: 'manager', ov: { 'invoice.edit': false } },
  { t: 'purchase_orders', a: 'approve_status', role: 'back_office', ov: { 'po.approve': true } },   // r419
  { t: 'purchase_orders', a: 'delete', role: 'back_office', ov: { 'po.delete': true } },
  { t: 'vendors', a: 'vendor_off', role: 'manager', ov: { 'vendor.delete': false } },
  { t: 'po_attachments', a: 'insert', role: 'helper_tech', ov: { 'po.attach_field': false } },
  { t: 'vendors', a: 'select', role: 'lead_tech', ov: { 'page.vendors': true } },   // a tech granted the Vendors page sees them
  { t: 'contracts', a: 'delete', role: 'back_office', ov: { 'contract.delete': true } },            // r421
  { t: 'recurring_contracts', a: 'delete', role: 'back_office', ov: { 'ms.delete': true } },
  { t: 'recurring_contracts', a: 'can_bill', role: 'manager', ov: { 'ms.edit': false } },
  { t: 'contracts', a: 'update', role: 'project_manager', ov: { 'contract.edit': true } },
  { t: 'catalog', a: 'select', role: 'lead_tech', ov: { 'page.catalog': true } },              // r422: a company can let its techs see the catalog
  { t: 'catalog', a: 'move_stock', role: 'lead_tech', ov: { 'page.inventory': true } },
  { t: 'catalog', a: 'catalog_price', role: 'back_office', ov: { 'settings.catalog': true } },
  { t: 'catalog', a: 'catalog_price', role: 'manager', ov: { 'settings.catalog': false } },
  { t: 'catalog', a: 'adjust_count', role: 'manager', ov: { 'inv.adjust': true } },
  { t: 'catalog', a: 'move_stock', role: 'lead_tech', ov: { 'page.scanner': true } },          // a company that gives its techs the scanner
  { t: 'catalog', a: 'select', role: 'lead_tech', ov: { 'page.scanner': true } },
  { t: 'time_entries', a: 'times_change', role: 'lead_tech', added: true, manual: true, ov: { 'time.clockteam': false } },   // r424
  { t: 'time_entries', a: 'times_change', role: 'helper_tech', assigned: true, manual: true, closed: true, ov: { 'time.correct': true } },
  { t: 'time_entries', a: 'times_change', role: 'manager', assigned: true, state: 'sealed', ov: { 'payroll.unlock': true } },
  { t: 'time_entries', a: 'select', role: 'back_office', ov: { 'time.viewall': false } },
  { t: 'time_off_requests', a: 'tor_approve', role: 'helper_tech', assigned: true, ov: { 'leave.approve': true } },
  { t: 'per_diem', a: 'select', role: 'lead_tech', ov: { 'page.perdiem': true } },
  { t: 'clock_sessions', a: 'insert', role: 'helper_tech', assigned: true, ov: { 'time.clock': false } },
  { t: 'app_collections', a: 'select', role: 'helper_tech', coll: 'absences', ov: { 'absence.view': true } },     // r425: one tech allowed to see who's out
  { t: 'app_collections', a: 'select', role: 'manager', coll: 'absences', ov: { 'absence.view': false } },
  { t: 'app_collections', a: 'flag_resolve', role: 'lead_tech', coll: 'lunchFlags', ov: { 'time.approveflag': false } },
  { t: 'app_collections', a: 'coll_retire', role: 'manager', coll: 'payrollLog', ov: { 'payroll.unlock': true } },
];

function buildCases(saved){
  const { defs, restrictions } = loadPermDefs();
  const cases = [];
  Object.keys(MAP).forEach(t => {
    ACTIONS.forEach(a => {
      const rule = MAP[t][a];
      if (!rule || rule === 'skip') return;
      ROLES.forEach(role => {
        const eff = makeEff(defs, restrictions, saved, {});
        cases.push({ t, a, role, expect: !!rule(eff, role) });
      });
    });
  });
  WO_EXTRA.forEach(x => {
    ROLES.forEach(role => {
      const eff = makeEff(defs, restrictions, saved, {});
      const flags = {}; TIME_FLAGS.forEach(f => { if (x[f]) flags[f] = x[f]; });
      cases.push(Object.assign({ t: x.t, a: x.a, role, expect: !!x.rule(eff, role) }, flags));
    });
  });
  PERSON_CASES.forEach(pc => {
    const eff = makeEff(defs, restrictions, saved, pc.ov);
    const hasFlag = TIME_FLAGS.some(f => pc[f]);
    const rule = hasFlag ? WO_EXTRA.find(x => x.t === pc.t && x.a === pc.a && sameFlags(x, pc)).rule
               : (MAP[pc.t][pc.a] || WO_EXTRA.find(x => x.t === pc.t && x.a === pc.a && !TIME_FLAGS.some(f => x[f])).rule);
    cases.push(Object.assign({}, pc, { expect: !!rule(eff, pc.role) }));
  });
  return cases;
}

// Summarise perm_audit() output → per-module pass/fail lines (what the CI log and the morning report print).
function summarise(results){
  const byMod = {};
  results.forEach(r => {
    const m = (MAP[r.t] && MAP[r.t].module) || r.t;
    const b = byMod[m] = byMod[m] || { pass: 0, fail: 0, setup: 0, items: [] };
    if (r.actual === null || r.actual === undefined) { b.setup++; b.items.push(r); }
    else if (!!r.actual === !!r.expect) b.pass++;
    else { b.fail++; b.items.push(r); }
  });
  return byMod;
}

module.exports = { ROLES, MAP, ACTIONS, PERSON_CASES, WO_EXTRA, loadPermDefs, makeEff, buildCases, summarise };
