// r425 — the shared log table (app_collections: lunch flags, absences, payroll log, …) enforced in the database
// (Addendum 4 rule 101). Offline: the database's role lists equal PERM_DEFS, the rules + guard exist, the answer key
// encodes Joe's 2026-12-07 decisions, and the screens follow the same switches.
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r425 shared log table enforced in the database ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');

ok('"See Who\'s Out" switch exists (absence.view): office, PMs and lead techs by default, not helpers',
   byKey['absence.view'] && !byKey['absence.view'].fixed && rolesOn('absence.view') === 'back_office,lead_tech,manager,owner,project_manager');

const sqlPath = __dirname + '/../migrations/r425-collections-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const calls = [...sql.matchAll(/app_perm_or_default\('([a-z_.]+)',\s*array\[([^\]]*)\]/g)];
  const bad = [];
  calls.forEach(c => {
    const roles = c[2].replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    if (roles !== rolesOn(c[1])) bad.push(c[1] + ' db=' + roles + ' app=' + rolesOn(c[1]));
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 20 && !bad.length, bad.join(' | '));
  ok('read / insert / update rules, NO delete rule, old open rules dropped',
     ['read', 'insert', 'update'].every(a => sql.indexOf('create policy "app_collections: ' + a + '"') >= 0) &&
     !/for delete/.test(sql) && /drop policy if exists "app_coll: active read"/.test(sql));
  ok('"mine" = the person name on the item (techName / tech)', /lower\(btrim\(coalesce\(p_data->>'techName', p_data->>'tech', ''\)\)\) = coalesce\(public\.app_my_name_l\(\), '#'\)/.test(sql));
  ok('absences are read by the person or "See Who\'s Out"', /p_coll = 'absences'[\s\S]*?'read' then return mine\s*\n\s*or public\.app_perm_or_default\('absence\.view'/.test(sql));
  ok('an absence for someone else needs "Approve Time Off"', /'absences'[\s\S]*?'insert' then return public\.app_perm_or_default\('leave\.approve'[\s\S]*?or \(mine and public\.app_perm_or_default\('leave\.request'/.test(sql));
  ok('a lunch flag is resolved only with "Approve Lunch Flags", never your own (owner excepted)',
     /lunchFlags'[\s\S]*?v_can := public\.app_perm_or_default\('time\.approveflag'[^;]*and \(v_owner or not v_mine\)/.test(sql) &&
     /array\['status','resolution','resolvedBy','resolvedAt'\]/.test(sql));
  ok('absence status / retire need "Approve Time Off"; payroll reopen needs "Unlock Processed Payroll"',
     /'absences' then\s*\n\s*v_can := public\.app_perm_or_default\('leave\.approve'/.test(sql) &&
     /'payrollLog' and tg_op = 'UPDATE'[\s\S]*?payroll\.unlock[\s\S]*?' reopen'/.test(sql));
  ok('an unknown collection is owner-only until it gets its own rule', /return public\.current_app_role\(\) = 'owner';/.test(sql));
  ok('check row documented', /3 \| 0 \| 0 \| true \| true/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

const cases = m.buildCases({});
const f = (a, coll, role, mine) => cases.find(c => c.t === 'app_collections' && c.a === a && c.coll === coll && c.role === role && !c.ov && !!c.assigned === !!mine);
ok('Joe 12/07 (1): nobody resolves their own lunch flag except the owner',
   f('flag_resolve', 'lunchFlags', 'owner', true).expect && !f('flag_resolve', 'lunchFlags', 'manager', true).expect &&
   !f('flag_resolve', 'lunchFlags', 'lead_tech', true).expect && f('flag_resolve', 'lunchFlags', 'lead_tech', false).expect);
ok('Joe 12/07 (2): absences seen by the person + office + dispatch people',
   f('select', 'absences', 'helper_tech', true).expect && !f('select', 'absences', 'helper_tech', false).expect &&
   f('select', 'absences', 'lead_tech', false).expect && f('select', 'absences', 'back_office', false).expect && !f('select', 'absences', 'estimator', false).expect);
ok('Joe 12/07 (3): only "Approve Time Off" reports an absence for someone else',
   !f('insert', 'absences', 'lead_tech', false).expect && f('insert', 'absences', 'lead_tech', true).expect && f('insert', 'absences', 'back_office', false).expect);
ok('Joe 12/07 (Chris Jackson): one helper tech can be granted "See Who\'s Out"',
   cases.some(c => c.t === 'app_collections' && c.a === 'select' && c.coll === 'absences' && c.role === 'helper_tech' && c.ov && c.ov['absence.view'] === true && c.expect));
ok('payroll period reopen = Unlock Processed Payroll only', f('coll_retire', 'payrollLog', 'owner', false).expect && !f('coll_retire', 'payrollLog', 'manager', false).expect);

const _paP = __dirname + '/../migrations/r425-perm-audit-collections-STAGING.sql';
const pa = fs.existsSync(_paP) ? fs.readFileSync(_paP, 'utf8') : '';   // r432: .sql never ships — CI has no copy
if (pa) {
ok('audit tool tries the shared log as each user (flag_resolve / abs_status / coll_retire)',
   /'per_diem_payments','app_collections'\)/.test(pa) && /when 'app_collections' then format\('insert into public\.app_collections/.test(pa));
ok('audit actions present', ['flag_resolve', 'abs_status', 'coll_retire'].every(a => pa.indexOf("a = '" + a + "'") >= 0));
} else console.log('  (SQL file not in this copy — database checks skipped)');

const wt = R('js/worktracking.js'), fld = R('js/field.js'), rep = R('js/reports.js');
ok('who\'s-out card follows "See Who\'s Out" and is actually shown (office + field dashboards)',
   /function _absenceTodayHTML\(\) \{\s*\n\s*if \(typeof hasPermission==='function' && !hasPermission\('absence\.view'\)\) return '';/.test(wt) &&
   /renderAbsenceDashboard\(\);\s*\/\/ r425/.test(rep) && /_absenceTodayHTML\(\) : ''\)\+/.test(rep));
ok('absence form: name locked to yourself without "Approve Time Off"',
   /nameEl\.readOnly = !_absOthers/.test(wt) && /!hasPermission\('leave\.approve'\) && _absMe\) name = _absMe/.test(wt));
ok('lunch flag: screen refuses your own flag, approver list comes from the matrix (not job titles), never yourself',
   /function _lfCanResolve\(f\)[\s\S]*?time\.approveflag[\s\S]*?!_lfIsMine\(f\) \|\| /.test(fld) &&
   /getPermMatrix\(\)\['time\.approveflag'\]/.test(fld) && /m\.name\.toLowerCase\(\)!==_lfMe/.test(fld) &&
   /!_lfCanResolve\(flag\)\) \{ showToast/.test(wt));
ok('year-end leave forfeit / rollover need "Mark Payroll Processed"', (wt.match(/!hasPermission\('payroll\.process'\)\) \{ showToast\('You do not have permission to change year-end leave'/g) || []).length === 2);

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
