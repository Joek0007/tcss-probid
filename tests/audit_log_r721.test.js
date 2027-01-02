// r721 — Audit log (Joe 12/30): the database records every change on the main records (who, when, box, before → after);
// each record has a History window; the company Audit Log screen reads from the server with filters, paging and CSV.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r721 audit log: record history + company screen ──');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const IX = rd('index.html'), C = rd('js/core.js'), A = rd('js/auth.js'), W = rd('js/workorders.js'), L = rd('js/leads.js'),
      P = rd('js/purchaseorders.js'), WT = rd('js/worktracking.js');
const AH = require(path.join(root, 'js', 'audithistory.js'));

// words
ok('known boxes get plain words', AH.ahFieldWord('job_name') === 'Job name' && AH.ahFieldWord('assigned_techs') === 'Techs' && AH.ahFieldWord('default_cost') === 'Cost');
ok('unknown boxes are turned into words', AH.ahFieldWord('ship_to_zip') === 'Ship-to ZIP' && AH.ahFieldWord('someNewThing') === 'Some new thing' && AH.ahFieldWord('foo_bar') === 'Foo bar');
ok('values: blank, yes/no, lists, quoted text', AH.ahValue(null) === '(blank)' && AH.ahValue('true') === 'Yes' && AH.ahValue('false') === 'No' &&
   AH.ahValue('["Joe","Dawn"]') === 'Joe, Dawn' && AH.ahValue('[]') === '(blank)' && AH.ahValue('"Open"') === 'Open');
ok('long values are cut at 300 characters', AH.ahValue('x'.repeat(400)).length === 301);
// describe
let d = AH.ahDescribe({ event:'changed', field:'payment_terms', old_value:'Net 30', new_value:'Due on Receipt' });
ok('a changed box reads "Payment terms: Net 30 → Due on Receipt"', d.what === 'Payment terms' && d.before === 'Net 30' && d.after === 'Due on Receipt');
d = AH.ahDescribe({ event:'changed', field:'Line added', old_value:null, new_value:'Cat6 drop — 4 ea' });
ok('a line added shows only the new line', d.what === 'Line added' && d.before === '' && d.after === 'Cat6 drop — 4 ea');
d = AH.ahDescribe({ event:'wo_status_changed', old_value:'"Scheduled"', new_value:'"Billed"' });
ok('work order status lines (r432) read as Status: Scheduled → Billed', d.what === 'Status' && d.before === 'Scheduled' && d.after === 'Billed');
d = AH.ahDescribe({ event:'quote_approval_approved', note:'Q-2107 approved' });
ok('the app\'s own events read in words with their note', d.what === 'Approved — Q-2107 approved');
ok('created / deleted / restored', AH.ahDescribe({event:'created'}).what === 'Created' && AH.ahDescribe({event:'deleted'}).what === 'Deleted' && AH.ahDescribe({event:'restored'}).what === 'Restored');
ok('older record-type names are read with the new ones', AH.AH_TYPES.purchase_order.also.indexOf('po') >= 0 && AH.AH_TYPES.customer.also.indexOf('customers') >= 0);

// History buttons on every record
['work_order','purchase_order','invoice','quote','customer','contact'].forEach(t => ok('History button on the ' + t + ' editor', new RegExp('data-hist="' + t + '" onclick="openRecordHistory\\(\'' + t + '\'\\)').test(IX)));
ok('History button in the lead window (only for a saved lead)', /\(l \? '<button type="button" id="ld-hist-btn"[\s\S]{0,300}openRecordHistory\(\\'lead\\'/.test(L));
ok('History button on a Work Tracking job', /id="wt-hist-btn" onclick="openRecordHistory\(\\'wt_project\\'\)/.test(WT));
ok('audithistory.js loads after backtrack.js', /js\/audithistory\.js\?v=r\d+/.test(IX) && IX.indexOf('js/audithistory.js') > IX.indexOf('js/backtrack.js'));

// which record is open
const doc = (vals) => ({ getElementById: (id) => (id in vals) ? { value: vals[id] } : null });
global.document = doc({ 'qq-id':'q-uuid-1', 'qq-num':'Q-2049', 'inv-existing-id':'', 'm-ctid':'c1', 'm-ctname':'Pat' });
ok('quote editor: the open quote id', JSON.stringify(AH.ahCurrent('quote')) === JSON.stringify({ id:'q-uuid-1', label:'Q-2049' }));
ok('a new invoice has no record yet', AH.ahCurrent('invoice') === null);
ok('contact window: the open contact', AH.ahCurrent('contact').id === 'c1');

// company screen: filters go to the server
const calls = [];
const qb = new Proxy({}, { get: (t, k) => (...a) => { calls.push(k + ':' + JSON.stringify(a)); return qb; } });
const alQuery = (C.match(/function _alQuery\(f, cols\)\{[\s\S]*?\n\}/) || [''])[0];
const ctx = { _sb: { from: (t) => { calls.push('from:' + t); return qb; } }, AH_TYPES: AH.AH_TYPES, Date };
vm.createContext(ctx); vm.runInContext(alQuery + '; this.q = _alQuery;', ctx);
ctx.q({ type:'purchase_order', actor:'Test Owner', action:'other', from:'2026-12-01', to:'2026-12-31', q:'PO-38,95' });
const cs = calls.join(' | ');
ok('type filter includes the older name (po)', /in:\["record_type",\["purchase_order","po"\]\]/.test(cs));
ok('person filter', /eq:\["actor_name","Test Owner"\]/.test(cs));
ok('"Other events" excludes created/changed/deleted/restored', /not:\["event","in","\(created,changed,deleted,restored\)"\]/.test(cs));
ok('date range: from midnight to the end of the last day', /gte:\["created_at"/.test(cs) && /lt:\["created_at"/.test(cs));
ok('search strips characters that break the filter', /or:\["record_label\.ilike\.\*PO-38 95\*,note\.ilike\.\*PO-38 95\*,record_id\.eq\.PO-38 95"\]/.test(cs));
ok('newest first', /order:\["created_at",\{"ascending":false\}\]/.test(cs));
ok('pages of 200 with Load more', /var AL_PAGE = 200;/.test(C) && /Load 200 more/.test(C));
ok('CSV downloads every matching line (up to 20,000), not just the screen', /async function alDownloadCSV\(\)[\s\S]{0,400}off < 20000/.test(C));
ok('screen keeps the permission message (r432)', /See Audit Log & Status History/.test(C.slice(C.indexOf('async function loadAuditLogFromCloud'))));
ok('filters: action select, search box, CSV button', /id="al-filter-action"/.test(IX) && /id="al-filter-q"/.test(IX) && /id="al-csv" onclick="alDownloadCSV\(\)"/.test(IX));
ok('the sync no longer downloads 500 audit lines every pass', !/from\('probid_audit'\)\.select\('\*'\)\.order\('created_at', \{ ascending: false \}\)\.limit\(500\)/.test(A));

// the app stops writing lines the database now writes
ok('work order save writes no "wo_saved"/"wo_created" line', !/auditLog\('wo_saved'/.test(W) && !/auditLog\('wo_created'/.test(W));
ok('tech assign/unassign write nothing (the Techs box is recorded)', !/auditLog\('wo_tech_assigned'/.test(C) && !/auditLog\('wo_tech_unassigned'/.test(C));
ok('lead create/trash/restore write nothing (the database records them)', !/auditLog\('lead_created'/.test(L) && !/auditLog\('lead_deleted'/.test(L) && !/auditLog\('lead_restored'/.test(L));

// PO lines: one line per save saying what changed
const poFn = (P.match(/function poLineChangeNote\(oldRows, newItems\)\{[\s\S]*?\n\}/) || [''])[0];
const pc = {}; vm.createContext(pc); vm.runInContext(poFn + '; this.f = poLineChangeNote;', pc);
const old = [{ description:'Cat6 box', part_num:'C6', qty_ordered:2, qty_received:0, unit_cost:100 }, { description:'Jacks', part_num:'J', qty_ordered:10, qty_received:0, unit_cost:2 }];
ok('same lines → nothing recorded', pc.f(old, [{ desc:'Cat6 box', partNum:'C6', qtyOrdered:2, qtyReceived:0, unitCost:100 }, { desc:'Jacks', partNum:'J', qtyOrdered:10, qtyReceived:0, unitCost:2 }]) === '');
ok('same lines in another order → nothing recorded', pc.f(old, [{ desc:'Jacks', partNum:'J', qtyOrdered:10, qtyReceived:0, unitCost:2 }, { desc:'Cat6 box', partNum:'C6', qtyOrdered:2, qtyReceived:0, unitCost:100 }]) === '');
const note = pc.f(old, [{ desc:'Cat6 box', partNum:'C6', qtyOrdered:3, qtyReceived:0, unitCost:100 }, { desc:'Patch cords', partNum:'P', qtyOrdered:5, qtyReceived:0, unitCost:3 }]);
ok('added, removed and changed lines in words', /Added: Patch cords × 5/.test(note) && /Removed: Jacks × 10/.test(note) && /Changed: Cat6 box \(qty 2 → 3\)/.test(note), note);
ok('PO save records the note before rewriting the lines', P.indexOf("auditLog('po_lines_changed'") > 0 && P.indexOf("auditLog('po_lines_changed'") < P.indexOf("await _sb.from('po_line_items').delete().eq('po_id',po.id);"));

// r722: found by the r721 log — a WO save wiped "Date opened" (no time entries loaded) and saved a 0% tax rate as blank
ok('r722: WO save keeps the date opened already on the work order', /var dateOpened = \(!isNew && typeof _existingWO !== 'undefined' && _existingWO && _existingWO\.dateOpened\) \? _existingWO\.dateOpened : null;/.test(W) && /if \(!dateOpened && labor\.length\)/.test(W));
ok('r722: a 0% tax rate is saved as 0, not blank', /tax_rate:\s+\(wo\.taxRate!=null && wo\.taxRate!=='' && !isNaN\(Number\(wo\.taxRate\)\)\) \? Number\(wo\.taxRate\) : null/.test(W));
ok('r722: Audit Log filters sit on one row (not full width)', /#page-auditlog \.page-header select,#page-auditlog \.page-header input\{width:auto!important/.test(IX));

// r723: old lines with no record name show the WO number, not the internal id
global.DB = { workOrders:[{ id:'wo-1', woNumber:'WO-100', customerName:'Acme' }] };
ok('r723: the line\'s own label wins', AH.ahRecordName({ record_label:'Q-1 · X', record_id:'q' }) === 'Q-1 · X');
ok('r723: another line for the same record lends its label', AH.ahRecordName({ record_type:'work_order', record_id:'wo-9' }, [{ record_id:'wo-9', record_label:'WO-9 · Z' }]) === 'WO-9 · Z');
ok('r723: the record on this device', AH.ahRecordName({ record_type:'work_order', record_id:'wo-1' }, []) === 'WO-100 · Acme');
ok('r723: the number at the start of the note', AH.ahRecordName({ record_type:'work_order', record_id:'wo-cismoke-17987', note:'WO-705655: Open → Void' }, []) === 'WO-705655');
ok('r723: the id only as the last resort', AH.ahRecordName({ record_type:'work_order', record_id:'wo-x', note:'' }, []) === 'wo-x');
ok('r723: names for records gone from this device are looked up on the server once per page', /ahFillLabels\(_al\.rows\)\.then/.test(C) && typeof AH.ahFillLabels === 'function');
ok('r724: a record deleted before the log started says so instead of a bare id', /Deleted — no number on record/.test(fs.readFileSync(path.join(root,'js','audithistory.js'),'utf8')));
ok('r723: the Audit Log screen and CSV use it', /ahRecordName\(r, rows\)/.test(C) && /ahRecordName\(r, all\)/.test(C));

// r731: readable in dark mode
ok('r731: dark mode makes History names/what-changed light and the Audit Log header dark', /body\.dark-mode #modal-ah \.ah-who,body\.dark-mode #modal-ah \.ah-what\{color:#eceff1/.test(IX) && /body\.dark-mode \.al-table thead tr\.al-head\{background:#263238/.test(IX) && /class="ah-who"/.test(fs.readFileSync(path.join(root,'js','audithistory.js'),'utf8')) && /class="al-head"/.test(C));

ok('r732: dark-mode Audit Log header cells and When column readable', /\.al-table thead th\{color:#b0bec5!important;background:#263238!important\}/.test(IX) && /\.al-table td\{color:#b0bec5!important\}/.test(IX) && /\.al-table \.al-change\{color:#cfd8dc/.test(IX) && /class="al-change"/.test(C));

ok('r733: receiving writes purchase_order, not the old po name', /'po_receiving', 'purchase_order', po\.id/.test(fs.readFileSync(path.join(root,'js','inventory.js'),'utf8')));

// the database side (only when the SQL file is in this checkout)
const sqlPath = path.join(root, '..', 'sql', 'r721_audit_log.sql');
if (fs.existsSync(sqlPath)) {
  const S = fs.readFileSync(sqlPath, 'utf8');
  ok('SQL: one recorder on every tracked table', ['quotes','work_orders','purchase_orders','app_invoices','invoice_payments','customers','contacts','leads','wt_projects','catalog'].every(t => S.includes("'" + t + "'")));
  ok('SQL: a save that changes nothing writes nothing', /continue when ov is not distinct from nv;/.test(S));
  ok('SQL: never blocks a save', /exception when others then\s+raise warning 'fn_audit_row_change/.test(S));
  ok('SQL: nobody can edit, delete or empty the log', /revoke update, delete, truncate, trigger, references on public\.probid_audit from authenticated;/.test(S));
  ok('SQL: a login cannot write through the recorder directly', /pg_trigger_depth\(\) = 0 and coalesce\(current_setting\('probid\.audit_lines', true\), ''\) <> '1'/.test(S));
  ok('SQL: History = anyone who can open the record; the whole log = audit.view', /app_perm_or_default\('audit\.view'[\s\S]{0,200}app_audit_can_see\(record_type, record_id\)/.test(S) && /security invoker/.test(S));
  ok('SQL: quote lines record only real changes (set compare, order ignored)', /row_number\(\) over \(partition by e\) rn/.test(S));
} else console.log('  (r721 SQL file not in this checkout — database checks skipped)');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
