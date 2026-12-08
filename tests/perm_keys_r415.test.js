// r415 — permissions done right: the new per-module keys, Joe's agreed TCSS defaults (voice review 2026-12-06), and the
// answer key for the database permission check. Offline; guards the rules so a later edit can't quietly change them.
'use strict';
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r415 permission keys + answer key ──');

const { defs, restrictions } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const D = (k, r) => byKey[k] && byKey[k].defaults[r] ? 1 : 0;

const NEW = ['wo.field','po.create','po.delete','invoice.edit','invoice.void','vendor.edit','vendor.delete','contract.edit','contract.delete','ms.edit','ms.delete','inventory.edit','expense.edit','scope.edit_other_co'];
ok('all new keys exist once', NEW.every(k => defs.filter(d => d.key === k).length === 1), NEW.filter(k => !byKey[k]).join(','));
ok('every key is unique', new Set(defs.map(d => d.key)).size === defs.length);

// Joe's decisions
ok('lead techs do not manage parts', D('wo.parts_manage','lead_tech') === 0 && D('wo.parts_manage','helper_tech') === 0);
ok('lead techs set only field statuses (no "change any status")', D('wo.change_status','lead_tech') === 0 && D('wo.status_field','lead_tech') === 1);
ok('lead + helper techs see only assigned work orders', D('wo.view_assigned_only','lead_tech') === 1 && D('wo.view_assigned_only','helper_tech') === 1);
ok('lead techs do not see inventory; project managers do', D('page.inventory','lead_tech') === 0 && D('page.inventory','project_manager') === 1);
ok('invoices: office only; void owner + manager', ['owner','manager','back_office'].every(r => D('page.invoices', r) && D('invoice.edit', r)) &&
   ['estimator','project_manager','lead_tech','helper_tech'].every(r => !D('page.invoices', r) && !D('invoice.edit', r)) &&
   D('invoice.void','back_office') === 0 && D('invoice.void','manager') === 1);
ok('POs: office creates, owner/manager delete, techs never create/edit', D('po.create','back_office') && !D('po.create','lead_tech') && !D('po.edit','helper_tech') && D('po.delete','manager') && !D('po.delete','back_office'));
ok('vendors: office + estimators see, office edits', D('page.vendors','estimator') === 1 && D('vendor.edit','estimator') === 0 && D('vendor.edit','back_office') === 1);
ok('contracts: office + PMs see, office edits', D('page.contracts','project_manager') === 1 && D('contract.edit','project_manager') === 0);
ok('managed services: office only', ['estimator','project_manager','lead_tech','helper_tech'].every(r => !D('page.recurring', r) && !D('ms.edit', r)));
ok('expenses: office edits', D('expense.edit','back_office') === 1 && D('expense.edit','lead_tech') === 0);
ok('field work on assigned jobs: on for techs, not estimators', D('wo.field','helper_tech') && D('wo.field','lead_tech') && !D('wo.field','estimator'));
ok('edit other-company records: owners only by default', ['manager','back_office','estimator','project_manager','lead_tech','helper_tech'].every(r => !D('scope.edit_other_co', r)));
ok('wo.view_assigned_only stays a restriction', restrictions.indexOf('wo.view_assigned_only') >= 0);

// answer key
const cases = m.buildCases({});
ok('answer key covers every module table × role', Object.keys(m.MAP).length >= 18 && cases.length > 450, cases.length);
const find = (t, a, role, ov) => cases.find(c => c.t === t && c.a === a && c.role === role && JSON.stringify(c.ov || null) === JSON.stringify(ov || null));
ok('a helper tech may not see or edit invoices', !find('app_invoices','select','helper_tech').expect && !find('app_invoices','update','helper_tech').expect);
ok('a helper tech sees an assigned WO but not an unassigned one', find('work_orders','select_assigned','helper_tech').expect && !find('work_orders','select','helper_tech').expect);
ok('owners can do everything in the key', cases.filter(c => c.role === 'owner' && !c.ov && c.a !== 'guard_desc').every(c => c.expect));   // guard_desc = "was a detail change kept out" (never for owners)
ok('per-person switches are in the key (grant + deny)', find('customers','update','helper_tech',{'cust.edit':true}).expect === true && find('work_orders','update','manager',{'wo.edit':false}).expect === false);
ok('a saved Settings change flows into the key', m.buildCases({ 'page.invoices': { estimator: true } }).find(c => c.t === 'app_invoices' && c.a === 'select' && c.role === 'estimator' && !c.ov).expect === true);
ok('soft-deleted modules are not hard-delete checked', !find('customers','delete','owner') && !find('quotes','delete','owner'));

// the database side exists in the repo, staging-only, never callable by app users
const _sqlP415 = __dirname + '/../migrations/r415-perm-audit-STAGING.sql';
const sql = fs.existsSync(_sqlP415) ? fs.readFileSync(_sqlP415, 'utf8') : '';   // r432: .sql never ships — CI has no copy
if (sql) {
ok('perm_audit SQL is staging-only and locked to the database owner', /RUN ON: STAGING only/.test(sql) && /revoke all on function public\.perm_audit\(jsonb,uuid,uuid\) from public, anon, authenticated/.test(sql));
ok('every step rolls back', /raise exception 'PERMAUDIT_ROLLBACK'/.test(sql) && /execute 'set local role authenticated'/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('CI driver refuses prod', /jzvoksidbelxibzbizvi/.test(R('tests/perm_audit.staging.js')));

const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
ok('SHELL_VERSION / APP_BUILD r415 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/)||[])[1]) >= 415 && _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/)||[])[1]) >= 415);
ok('dispatch.js carries ?v=r415 or later', _num((html.match(/js\/dispatch\.js\?v=([a-z0-9]+)/)||[])[1]) >= 415);
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
