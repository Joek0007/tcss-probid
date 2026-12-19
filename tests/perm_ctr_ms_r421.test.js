// r421 — legal contracts + managed services enforced in the database (Addendum 4 rule 97). Offline: the database's role
// lists equal PERM_DEFS, billing needs "Edit Managed Services", deleted contracts can't come back, the answer key covers
// another company / billing / per-person, and the screens follow the matrix (no role-name checks).
// (SQL checks run only when the hand-run file is in the repo — the deploy zip and CI don't carry *.sql.)
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8').split("if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never \"saved\" on an out-of-date build */ ").join('');   // r561 old-build save stop is checked in its own test
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r421 contracts + managed services enforced ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');
ok('matrix: contracts office + PMs see, office edits, owner/manager delete; managed services office, owner/manager delete',
   rolesOn('page.contracts') === 'back_office,manager,owner,project_manager' && rolesOn('contract.edit') === 'back_office,manager,owner' && rolesOn('contract.delete') === 'manager,owner' &&
   rolesOn('page.recurring') === 'back_office,manager,owner' && rolesOn('ms.edit') === 'back_office,manager,owner' && rolesOn('ms.delete') === 'manager,owner');

const sqlPath = __dirname + '/../migrations/r421-contracts-ms-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const calls = [...sql.matchAll(/app_perm_or_default\('([a-z_.]+)',\s*array\[([^\]]*)\]/g)];
  const bad = [];
  calls.forEach(c => {
    const roles = c[2].replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    const want = c[1] === 'scope.edit_other_co' ? 'owner' : rolesOn(c[1]);
    if (roles !== want) bad.push(c[1] + ' db=' + roles + ' app=' + want);
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 20 && !bad.length, bad.join(' | '));
  ok('open rules and role-NAME delete rules removed', /drop policy if exists "contracts_all"/.test(sql) && /drop policy if exists "probid restrict delete contracts"/.test(sql) &&
     /drop policy if exists "rc_all"/.test(sql) && /drop policy if exists "probid restrict delete recurring_contracts"/.test(sql) && /drop policy if exists "ri_all"/.test(sql));
  ok('an upsert of an existing contract is judged by the edit rule', /ctr_row_exists\(id\)/.test(sql) && /rc_row_exists\(id\)/.test(sql));
  ok('own-only people don\'t see contracts / managed services (not linked to a customer yet)', (sql.match(/and not \(select app_restricted\('scope\.own_only'\)\)/g) || []).length === 2);
  ok('another company\'s record editable only with scope.edit_other_co', (sql.match(/scope\.edit_other_co/g) || []).length >= 6);
  ok('deleted contracts / managed-service contracts can\'t come back', /trg_ctr_tombstone after delete on public\.contracts/.test(sql) && /trg_ctr_block_resurrect before insert on public\.contracts/.test(sql) &&
     /trg_rc_tombstone after delete on public\.recurring_contracts/.test(sql) && /trg_rc_block_resurrect before insert on public\.recurring_contracts/.test(sql));
  ok('running billing needs the page AND "Edit Managed Services" (server/cron without a user still pass)', /function public\._caller_can_bill\(\)[\s\S]*auth\.uid\(\) is null or[\s\S]*page\.recurring[\s\S]*and public\.app_perm_or_default\('ms\.edit'/.test(sql));
  ok('active-user check once per query on all three', /foreach t in array array\['contracts','recurring_contracts','recurring_invoices'\]/.test(sql));
  ok('check row documented', /expect: 4 \| 4 \| 4 \| 0 \| 4 \| true/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

const cases = m.buildCases({});
const f = (t, a, role, co) => cases.find(c => c.t === t && c.a === a && c.role === role && !c.ov && (c.co || null) === (co || null));
ok('back office edits contracts + managed services, bills, but cannot delete', f('contracts','update','back_office').expect && f('recurring_contracts','update','back_office').expect && f('recurring_contracts','can_bill','back_office').expect &&
   !f('contracts','delete','back_office').expect && !f('recurring_contracts','delete','back_office').expect);
ok('PMs see contracts but don\'t change them; no managed services', f('contracts','select','project_manager').expect && !f('contracts','update','project_manager').expect && !f('recurring_contracts','select','project_manager').expect);
ok('techs and estimators: none of it, and can\'t bill', ['lead_tech','helper_tech','estimator'].every(r => !f('contracts','select',r).expect && !f('recurring_contracts','select',r).expect && !f('recurring_contracts','can_bill',r).expect));
ok('another company\'s contract / managed service: owner only', f('contracts','select','owner','DCC').expect && !f('contracts','select','manager','DCC').expect && !f('recurring_contracts','select','back_office','DCC').expect);
ok('per person: back office granted delete can; a manager without "Edit Managed Services" can\'t bill',
   cases.find(c => c.t === 'contracts' && c.a === 'delete' && c.ov).expect === true && cases.find(c => c.t === 'recurring_contracts' && c.a === 'delete' && c.ov).expect === true &&
   cases.find(c => c.a === 'can_bill' && c.ov).expect === false);

const ct = R('js/contracts.js'), rc = R('js/recurring.js');
ok('no role-name checks left in contracts.js / recurring.js', !/_canDeleteOfficeRecords/.test(ct) && !/_canDeleteOfficeRecords/.test(rc));
ok('contracts: + New / Save / Save as New follow contract.edit and refuse on their own; ⋮ delete follows contract.delete',
   /function openNewContract\(\) \{\n  if \(!_ctrCan\('contract\.edit'\)\)/.test(ct) && /async function saveContract\(\) \{\n  if \(!_ctrCan\('contract\.edit'\)\)/.test(ct) && /function duplicateContract\(\) \{\n  if \(!_ctrCan\('contract\.edit'\)\)/.test(ct) &&
   /if \(!_ctrCan\('contract\.delete'\)\)/.test(ct) && /\(_cDel\?'<div[^']*contractMenu/.test(ct) && ct.indexOf('#page-contracts [onclick="openNewContract()"]') > 0 && ct.indexOf('#modal-contract [onclick="saveContract()"]') > 0);
ok('managed services: new / save / do-not-bill / billing run / generate / send / settings follow ms.edit and refuse on their own',
   ['function openNewRC() {', 'async function saveRC() {', 'function rcToggleDoNotBill(id) {', 'function openBillingRun() {', 'async function executeBillingRun() {', 'async function rcGenerateNow(){', 'function rcOpenSendConfirm(mode){', 'async function rcDoSend(){', 'function _saveMSSettings() {']
     .every(h => rc.indexOf(h + "\n  if (!_msCan('ms.edit'))") >= 0));
ok('managed services: ⋮ delete = ms.delete, drag-reorder = ms.edit, + New / Generate hidden, Save hidden when view-only',
   /if \(!_msCan\('ms\.delete'\)\)/.test(rc) && /\(_msCan\('ms\.delete'\)\?'<div[^']*rcMenu/.test(rc) && /row\.draggable = _msCan\('ms\.edit'\);/.test(rc) &&
   rc.indexOf("['openNewRC()','rcGenerateNow()']") > 0 && rc.indexOf('#modal-rc [onclick="saveRC()"]') > 0);

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
