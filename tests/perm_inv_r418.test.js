// r418 — invoices enforced in the database (Addendum 4 rule 92). Offline: the database's role lists equal PERM_DEFS,
// the void guard + payment rules are what was verified on staging, the answer key covers void / un-void / another
// company / payments, and the screen hides what the person can't do. (SQL checks run only when the hand-run file is in
// the repo — the deploy zip and CI don't carry *.sql.)
'use strict';
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r418 invoices enforced ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');

ok('matrix: invoices office-only, void owner + manager', rolesOn('page.invoices') === 'back_office,manager,owner' && rolesOn('invoice.edit') === 'back_office,manager,owner' && rolesOn('invoice.void') === 'manager,owner');

const sqlPath = __dirname + '/../migrations/r418-invoices-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const calls = [...sql.matchAll(/app_perm_or_default\('([a-z_.]+)',\s*array\[([^\]]*)\]/g)];
  const bad = [];
  calls.forEach(c => {
    const roles = c[2].replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    const want = c[1] === 'scope.edit_other_co' ? 'owner' : rolesOn(c[1]);
    if (roles !== want) bad.push(c[1] + ' db=' + roles + ' app=' + want);
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 12 && !bad.length, bad.join(' | '));
  ok('open rule and role-NAME payment rules removed', /drop policy if exists "app_invoices authenticated all"/.test(sql) && /drop policy if exists "probid payments insert"/.test(sql) && /drop policy if exists "Auth users manage invoice_payments"/.test(sql));
  ok('an upsert of an existing invoice is judged by the edit rule', /inv_row_exists\(id\)/.test(sql));
  ok('own-only / another company: only through a customer the person can see', /not \(select app_restricted\('scope\.own_only'\)\)/.test(sql) && /exists \(select 1 from public\.customers c where c\.id = \(case when \(app_invoices\.data->>'customerId'\)/.test(sql));
  ok('another company\'s invoice is editable only with scope.edit_other_co', (sql.match(/scope\.edit_other_co/g) || []).length >= 3);
  ok('void guard: into or out of void needs invoice.void, else old status + data kept', /fn_inv_void_guard/.test(sql) && /was_void is distinct from now_void/.test(sql) && /new\.status := old\.status;\s*new\.data := old\.data;/.test(sql));
  ok('guard logs what it kept (never silent) and lets server functions through', /'perm_guard_kept', 'invoice'/.test(sql) && /if current_user <> 'authenticated' or auth\.uid\(\) is null then return new/.test(sql) && !/fn_inv_void_guard\(\)\s*returns trigger language plpgsql security definer/.test(sql));
  ok('payments follow their invoice (read = invoice visible; record = edit; change/remove = void)', /"invoice_payments: read"[\s\S]*exists \(select 1 from public\.app_invoices i/.test(sql) && /"invoice_payments: insert"[\s\S]*invoice\.edit/.test(sql) && /"invoice_payments: delete"[\s\S]*invoice\.void/.test(sql));
  ok('speed: customer index + active-user check once per query', /idx_app_invoices_customer on public\.app_invoices \(\(data->>'customerId'\)\)/.test(sql) && /alter policy active_users_only on public\.%I using \(\(select is_active_user\(\)\)\)/.test(sql));
  ok('check row documented', /expect: 4 \| 4 \| 0 \| 1/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

// answer key
const cases = m.buildCases({});
const f = (t, a, role, co) => cases.find(c => c.t === t && c.a === a && c.role === role && !c.ov && (c.co || null) === (co || null));
ok('back office edits but cannot void or un-void (Joe\'s default)', f('app_invoices','update','back_office').expect && !f('app_invoices','void_status','back_office').expect && !f('app_invoices','unvoid_status','back_office').expect);
ok('owner and manager void and un-void', f('app_invoices','void_status','manager').expect && f('app_invoices','unvoid_status','owner').expect);
ok('techs, estimators, PMs: no invoices, no payments', ['estimator','project_manager','lead_tech','helper_tech'].every(r => !f('app_invoices','select',r).expect && !f('invoice_payments','insert',r).expect));
ok('another company\'s invoice: owner only', f('app_invoices','select','owner','DCC').expect && !f('app_invoices','select','manager','DCC').expect);
ok('per person: a back-office person granted "Void Invoices" can void; a manager switched off cannot',
   cases.find(c => c.a === 'void_status' && c.role === 'back_office' && c.ov).expect === true && cases.find(c => c.a === 'void_status' && c.role === 'manager' && c.ov).expect === false);
ok('payments: back office records, only owner/manager change or remove', f('invoice_payments','insert','back_office').expect && !f('invoice_payments','delete','back_office').expect && f('invoice_payments','update','manager').expect);

// screen
const q = R('js/quotes.js'), cal = R('js/calendar.js');
ok('list: Void/Unvoid only with invoice.void; 💵 / ✓ Paid only with invoice.edit; View instead of Edit', /var _canEd = _invCan\('invoice\.edit'\), _canVoid = _invCan\('invoice\.void'\)/.test(q) && /[(,] ?!_canVoid\?'':\(isVoid\?/.test(q) && /_canEd&&!isVoid&&!isPaid\?'<button[^']*openRecordPayment/.test(q) && /👁 View/.test(q));
ok('void / un-void / paid refuse without the key (stale button)', /async function voidInvoice\(invId\) \{\n  if \(typeof _invCan==='function' && !_invCan\('invoice\.void'\)\)/.test(q) && /function unvoidInvoice\(invId\) \{\n  if \(typeof _invCan==='function' && !_invCan\('invoice\.void'\)\)/.test(q) && /function markInvoicePaid\(invId\) \{\n  if \(typeof _invCan==='function' && !_invCan\('invoice\.edit'\)\)/.test(q));
ok('editor view-only: Save / Print / Email hidden + refuse; applied on both open paths', (q.match(/_invApplyEditorPerms\(\);/g) || []).length === 2 && /\[onclick\*="saveInvoiceOnly"\],\[onclick\*="saveAndPrintInvoice"\],\[onclick\*="emailInvoiceDirect"\]/.test(q) &&
   /async function saveInvoiceOnly\(\) \{(?:if \(typeof _staleSaveStop[^\n]*)?\n  if \(typeof _invCan==='function' && !_invCan\('invoice\.edit'\)\)/.test(q) && /async function saveAndPrintInvoice\(\) \{(?:if \(typeof _staleSaveStop[^\n]*)?\n  if \(typeof _invCan==='function' && !_invCan\('invoice\.edit'\)\)/.test(q) && /function emailInvoiceDirect\(\) \{\n  if \(typeof _invCan==='function' && !_invCan\('invoice\.edit'\)\)/.test(q));
ok('recording a payment follows the matrix, not role names', /async function _recordInvoicePayment\(inv, p\) \{\n  if \(typeof hasPermission==='function' && !hasPermission\('invoice\.edit'\)\)/.test(cal) && /async function savePaymentRecord\(\) \{[\s\S]{0,700}await _recordInvoicePayment\(inv,/.test(cal) && !/\['owner','manager','back_office'\]\.indexOf\(_role\) < 0/.test(cal) && /function openRecordPayment\(invId\) \{\n  if \(typeof hasPermission/.test(cal));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
