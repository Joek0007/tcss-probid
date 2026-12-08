// r416 — work orders enforced in the database (Addendum 4 rule 92). Offline: the database's role lists must equal
// PERM_DEFS (rule 70), the guard and policies are what was verified on staging, and the answer key covers assigned work,
// the field-only guard and another company's WO. (The SQL checks run only when the hand-run file is in the repo — the
// deploy zip and CI don't carry *.sql.)
'use strict';
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r416 work orders enforced ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');

const sqlPath = __dirname + '/../migrations/r416-work-orders-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  // every app_perm_or_default / app_restricted_d call's role list must equal PERM_DEFS for that key
  const calls = [...sql.matchAll(/app_(?:perm_or_default|restricted_d)\('([a-z_.]+)',\s*(?:array\[([^\]]*)\]|'\{([^}]*)\}'::text\[\]|%L::text\[\])/g)];
  let bad = [];
  calls.forEach(c => {
    const key = c[1]; const list = (c[2] || c[3] || '');
    if (!list) return;   // built with format(%L) — checked below
    const roles = list.replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    const want = key === 'scope.edit_other_co' ? 'owner' : rolesOn(key);
    if (roles !== want) bad.push(key + ' db=' + roles + ' app=' + want);
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 12 && !bad.length, bad.join(' | '));
  ok('child rows: wo.edit / wo.parts_manage lists equal PERM_DEFS', sql.indexOf("'{owner,manager,back_office}'") > 0 && rolesOn('wo.parts_manage') === 'back_office,manager,owner' &&
     sql.indexOf("'{owner,manager,back_office,project_manager}'") > 0 && rolesOn('wo.edit') === 'back_office,manager,owner,project_manager');
  ok('no open (true) write rule left on work orders or their children', /drop policy if exists "Auth users manage work_orders"/.test(sql) && /drop policy if exists "probid restrict delete work_orders"/.test(sql));
  ok('field-only guard: without "Edit WO Details" only status changes, to a field status', /fn_wo_field_only_guard/.test(sql) && /wo_status_is_field\(new\.status\)/.test(sql) && /jsonb_populate_record\(new/.test(sql));
  ok('guard writes what it kept to the audit log (never silent)', /'perm_guard_kept'/.test(sql) && /'aud-guard-' \|\| gen_random_uuid/.test(sql));
  ok('guard lets server functions through (runs as the caller, checks current_user)', /if current_user <> 'authenticated' or auth\.uid\(\) is null then return new/.test(sql) && !/fn_wo_field_only_guard\(\)\s*returns trigger language plpgsql security definer/.test(sql));
  ok('an upsert of an existing WO is judged by the edit rule', /wo_row_exists\(id\)/.test(sql));
  ok('assigned techs see their WOs (login id or name), checked once per query', /assigned_tech_ids @> array\[\(select auth\.uid\(\)::text\)\]/.test(sql) && /assigned_techs @> array\[\(select app_my_name\(\)\)\]/.test(sql));
  ok('own-only and another company: only through a customer the person can see', /exists \(select 1 from public\.customers c where c\.id = \(case when work_orders\.customer_id/.test(sql) && /not \(select app_restricted\('scope\.own_only'\)\)/.test(sql));
  ok('another company\'s WO is editable only with scope.edit_other_co', (sql.match(/scope\.edit_other_co/g) || []).length >= 3);
  ok('child rows: one policy per action (no FOR ALL write rule)', !/for all to authenticated/.test(sql) && /"%s: insert"/.test(sql) && /"%s: delete"/.test(sql));
  ok('active-user check once per query on WO tables', /alter policy active_users_only on public\.%I using \(\(select is_active_user\(\)\)\)/.test(sql));
  ok('check row documented', /expect: 4 \| 0 \| 15 \| 1/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

// answer key
const cases = m.buildCases({});
const f = (t, a, role, extra) => cases.find(c => c.t === t && c.a === a && c.role === role && !c.ov && !!c.assigned === !!(extra && extra.assigned) && (c.co || null) === ((extra && extra.co) || null));
ok('a helper tech may change status on an assigned WO, not details', f('work_orders','status_field','helper_tech',{assigned:true}).expect && f('work_orders','guard_desc','helper_tech',{assigned:true}).expect && !f('work_orders','status_office','helper_tech',{assigned:true}).expect);
ok('a lead tech may add a field log / checklist / own expense on an assigned WO, not parts', f('wo_field_logs','insert','lead_tech',{assigned:true}).expect && f('wo_checklist','insert','lead_tech',{assigned:true}).expect && !f('wo_parts','insert','lead_tech',{assigned:true}).expect && f('wo_expenses','insert','lead_tech',{assigned:true}).expect);
ok('…but only the office edits or deletes an expense', !f('wo_expenses','update','lead_tech').expect && !f('wo_expenses','delete','helper_tech').expect);
ok('office edits details (guard does not apply)', !f('work_orders','guard_desc','back_office',{assigned:true}).expect && f('work_orders','status_office','back_office',{assigned:true}).expect);
ok('another company\'s WO: owner only', f('work_orders','select','owner',{co:'DCC'}).expect && !f('work_orders','select','manager',{co:'DCC'}).expect);
ok('a helper tech granted "Edit WO Details" still edits only WOs they can see', cases.find(c => c.t === 'work_orders' && c.a === 'update' && c.role === 'helper_tech' && c.ov && c.ov['wo.edit'] === true).expect === false);
ok('back office can no longer delete WOs (matches the matrix)', !f('work_orders','delete','back_office').expect && f('work_orders','delete','manager').expect);

// Settings: one Inventory section
const src = R('js/dispatch.js');
const order = defs.map(d => d.group);
const runs = order.filter((g, i) => g === 'Inventory' && order[i - 1] !== 'Inventory').length;
ok('Settings → Permissions shows one Inventory section', runs === 1, runs);

const html = R('index.html'), sw = R('sw.js');
const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
ok('SHELL_VERSION / APP_BUILD r416 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/)||[])[1]) >= 416 && _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/)||[])[1]) >= 416);
ok('dispatch.js carries ?v=r416 or later', _num((html.match(/js\/dispatch\.js\?v=([a-z0-9]+)/)||[])[1]) >= 416);
// screen: a person without "Edit WO Details" isn't offered changes the database would keep out
const wo = R('js/workorders.js');
const ap = (wo.match(/function _applyWOPermissions\(\)\{[\s\S]*?\n\}/) || [''])[0];
ok('no Edit WO Details → Save, site, team and company controls hidden/disabled', /\[onclick\*="saveWorkOrder"\],\[onclick\*="woSaveSiteFromWO"\],\[onclick\*="openTeamModal"\],\[onclick\*="woRemoveTech"\]/.test(ap) && /getElementById\('wo-co'\)/.test(ap));
ok('…with a plain note of what they CAN do; note removed for editors', /wo-fieldonly-note/.test(ap) && /You can change the status, write your field log/.test(ap) && /_n\.remove\(\)/.test(ap));
ok('workorders.js carries ?v=r416 or later', _num((html.match(/js\/workorders\.js\?v=([a-z0-9]+)/)||[])[1]) >= 416);
const _wo2 = R('js/workorders.js');
ok('screen: parts form only with wo.parts_manage; otherwise "set Part(s) Needed + comment"', /!hasPermission\('wo\.parts_manage'\)/.test(_wo2) && /Need a part\? Set the status to <b>Part\(s\) Needed<\/b>/.test(_wo2));
ok('screen: expense edit/delete and team ✕ only with wo.edit', /hasPermission\('wo\.edit'\)\) \?\s*\n\s*'<button class="btn btn-outline btn-sm" onclick="editWOExpense/.test(_wo2) && /only people who edit the job change its team/.test(_wo2));
const _sql2 = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
if (_sql2) ok('database: techs add their own expenses on assigned WOs (insert only, own switch wo.expense_own)', /if t = 'wo_expenses' then\s*\n\s*cond_ins := cond \|\|/.test(_sql2) && /''wo\.expense_own''/.test(_sql2));
ok('wo.expense_own defaults = office + PM + lead/helper tech', rolesOn('wo.expense_own') === 'back_office,helper_tech,lead_tech,manager,owner,project_manager');
ok('screen: expense add form only for office or someone assigned with wo.expense_own', /var canAddExp = \(typeof hasPermission!=='function'\) \|\| hasPermission\('wo\.edit'\) \|\| \(hasPermission\('wo\.expense_own'\) && _onIt\)/.test(_wo2) && /if \(!canAddExp\) html = html\.slice\(0, _expFormStart\)/.test(_wo2));
ok('a tech switched off for own expenses is refused (per-person)', cases.find(c => c.t === 'wo_expenses' && c.ov && c.ov['wo.expense_own'] === false).expect === false);
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
