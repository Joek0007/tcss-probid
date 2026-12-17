// r433 — a device keeps only what its person may SEE, sends only what they may WRITE, never re-sends a refused row until
// it changes, and sign-out clears the device copy (unless changes are still unsent). Measured 2026-12-08 on staging:
// Test Tech's browser (back to lead tech after the permission tests) kept 2,008 customers / 2,504 contacts / 8,006 job
// expenses / 1,559 invoices / 276 managed-services contracts and re-sent them every cycle (~264,000 refusals in 12 h).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const auth = R('js/auth.js'), core = R('js/core.js'), disp = R('js/dispatch.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
function cut(src, a0, b0){ const a = src.indexOf(a0), b = src.indexOf(b0, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + a0); return src.slice(a, b); }
console.log('── r433 device keeps only what its person may see / send ──');

// load the real helpers + _officeDirty with stand-ins
const block = cut(auth, '// r433 — a device keeps only what its person may SEE', '\n// r33 (QUOTES F1)');
function make(perms){
  const env = {};
  const f = new Function('DB', '_currentUser', 'hasPermission', '_officeSnap', '_officeHashFor', '_scheduleLocalPersist', 'console',
    block + '; return { _GATED, _canPushTable, _dropUnviewable, _isRefusal, _noteRefusal, _refusedCount, _officeDirty };');
  env.DB = {}; env.snap = { customers: {}, invoices: {} }; env.persisted = 0;
  env.api = f(env.DB, { role: 'lead_tech' }, k => !!perms[k], env.snap, (t, r) => JSON.stringify([r.id, r.name, r.v]), () => env.persisted++, { log(){}, warn(){} });
  return env;
}

// every gated key exists in the one matrix (rule 70)
const e0 = make({});
const keys = []; e0.api._GATED.forEach(g => { [].concat(g.view, g.write).forEach(k => keys.push(k)); });   // r435: view may be a list
ok('every permission key used is in PERM_DEFS', keys.every(k => disp.indexOf("{key:'" + k + "'") >= 0), keys.filter(k => disp.indexOf("{key:'" + k + "'") < 0).join(','));

// (1) lead tech with nothing → leftovers removed, brand-new unsent work kept
const e1 = make({});
e1.DB.customers = Array.from({ length: 2008 }, (_, i) => ({ id: 'c' + i, name: 'C' + i, _sh: 'x', _synced: true }));
e1.DB.customers.push({ id: 'cNEW', name: 'typed offline, never sent' });
e1.DB.contacts = Array.from({ length: 2504 }, (_, i) => ({ id: 'k' + i, _synced: true }));
e1.DB.invoices = Array.from({ length: 1559 }, (_, i) => ({ id: 'i' + i, _synced: true }));
e1.DB.recurringContracts = Array.from({ length: 276 }, (_, i) => ({ id: 'r' + i, _synced: true }));
e1.DB.workOrders = [{ id: 'w1', _synced: true }];   // (r435: no page.workorders in this person's set → customers still dropped)
e1.DB._refused = { customers: { c1: 'h' } };
const n = e1.api._dropUnviewable();
ok('Test Tech\'s leftovers are removed (2,008 + 2,504 + 1,559 + 276)', n === 2008 + 2504 + 1559 + 276, n);
ok('a never-sent local record is kept (someone\'s unsent work)', e1.DB.customers.length === 1 && e1.DB.customers[0].id === 'cNEW');
ok('tables outside the list (work orders) are untouched', e1.DB.workOrders.length === 1);
ok('refusal memory for a removed table is cleared; the copy is saved', !e1.DB._refused.customers && e1.persisted === 1);

// office person keeps everything
const all = {}; keys.forEach(k => all[k] = true);
const e2 = make(all);
e2.DB.customers = [{ id: 'c1', _synced: true }]; e2.DB.invoices = [{ id: 'i1', _synced: true }];
ok('an office person keeps everything', e2.api._dropUnviewable() === 0 && e2.DB.customers.length === 1 && e2.DB.invoices.length === 1);

// (2) write gate
const e3 = make({ 'cust.view': true });
ok('can see customers but not edit → customers are not sent', e3.api._canPushTable('customers') === false && e3.api._canPushTable('contacts') === false);
ok('tables outside the list are not blocked here (database + refusal memory decide)', e3.api._canPushTable('wo_expenses') === true);
ok('office person may send', e2.api._canPushTable('customers') && e2.api._canPushTable('invoices') && e2.api._canPushTable('recurring_contracts'));

// (3) refusal memory
const e4 = make(all);
const rec = { id: 'x1', name: 'A', v: 1 };
ok('a row never synced is "changed"', e4.api._officeDirty('customers', rec) === true);
ok('a database refusal is recognised (42501 / row-level security)', e4.api._isRefusal({ code: '42501' }) && e4.api._isRefusal({ message: 'new row violates row-level security policy for table "customers"' }) && !e4.api._isRefusal({ message: 'timeout' }));
e4.api._noteRefusal('customers', rec, { code: '42501', message: 'rls' });
ok('a refused row is NOT re-sent while unchanged', e4.api._officeDirty('customers', rec) === false && e4.api._refusedCount() === 1);
rec.v = 2;
ok('once it is edited again it is tried again', e4.api._officeDirty('customers', rec) === true);
e4.api._noteRefusal('customers', rec, null);
ok('a successful save clears the memory', e4.api._refusedCount() === 0);
e4.api._noteRefusal('customers', { id: 'y', name: 'B' }, { message: 'network timeout' });
ok('a timeout is not a refusal (it keeps retrying as before)', e4.api._refusedCount() === 0);

// wiring
const push = auth.slice(auth.indexOf('async function pushAllToCloud'));
ok('sync start removes what the person can no longer view', /_dropUnviewable\(\);\s+\/\/ r433/.test(cut(auth, 'async function _syncAllFromCloudImpl', 'window._syncInProgress = true')));
ok('push loops gated: customers, contacts, invoices, managed services, contracts', ['customers', 'contacts', 'invoices', 'recurring_contracts', 'contracts'].every(t => push.indexOf("_canPushTable('" + t + "')") > 0));
ok('refusals recorded for customers, contacts, quotes, WO parts/labor/expenses/checklist, managed services, time, work days, invoices',
   ["'quotes', q", "'customers', c", "'contacts', ct", "'wo_parts', wp", "'wo_labor', wl", "'wo_expenses', we", "'wo_checklist', wc", "'recurring_contracts', rc"].every(x => push.indexOf(x) > 0)
   && /_noteRefusal\('time_entries', te, teErr\)/.test(push) && /_noteRefusal\('app_work_days', wd, wdErr\)/.test(push) && /_noteRefusal\('invoices', inv0, invErr\)/.test(push));
ok('save-status line says when changes were refused', /not allowed to save — kept on this device only/.test(auth));

// (4) sign-out
const so = cut(auth, 'async function signOut()', '\nfunction updateUserBadge');
ok('sign-out asks first when changes have not reached the cloud (Stay signed in / Sign out anyway)', /probid_unsent/.test(so) && /Stay signed in/.test(so) && /Sign out anyway/.test(so) && /startAutoSync\(\); \} catch\(e\)\{\} return;/.test(so));
ok('nothing unsent → the device copy is cleared before signing out', /\} else \{\s*try \{ _clearDeviceCopy\(\); \}/.test(so) && so.indexOf('_clearDeviceCopy()') < so.indexOf('await _sb.auth.signOut('));
ok('clearing removes the main copy + both backup snapshots and blocks a late re-save', /localStorage\.removeItem\(DB_KEY\)/.test(so) && /BACKUP_LASTGOOD_KEY, BACKUP_DAILY_KEY/.test(so) && /idbDel\(_bkKey\(b\)\)/.test(so) && /__probidNoPersist = true/.test(so));
ok('the persist step honours the block', /if \(window\.__probidNoPersist\) \{ _persistPending = false; return; \}/.test(core) && /function idbDel\(key\)/.test(core));

ok('build r433 everywhere', /APP_BUILD = 'v9 · r(43[3-9]|4[4-9]\d|[5-9]\d\d)'/.test(html) && /SHELL_VERSION = 'r(43[3-9]|4[4-9]\d|[5-9]\d\d)'/.test(sw) && /js\/auth\.js\?v=r(43[3-9]|4[4-9]\d|[5-9]\d\d)/.test(html) && /js\/core\.js\?v=r(43[3-9]|4[4-9]\d|[5-9]\d\d)/.test(html));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
