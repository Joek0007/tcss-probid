// r424 — time, day records, clock sessions / events, time off and per diem enforced in the database (Addendum 4 rule 100).
// Offline: the database's role lists equal PERM_DEFS, every table has its four rules + guards, the answer key encodes Joe's
// 2026-12-07 decisions, and the screens follow the same switches. (SQL checks run only when the hand-run file is in the repo.)
const fs = require('fs');
const m = require('./perm_audit_map.js');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r424 time enforced in the database ──');

const { defs } = m.loadPermDefs();
const byKey = {}; defs.forEach(d => { byKey[d.key] = d; });
const rolesOn = k => Object.keys(byKey[k].defaults).filter(r => byKey[k].defaults[r]).sort().join(',');

const sqlPath = __dirname + '/../migrations/r424-time-enforced.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const calls = [...sql.matchAll(/app_perm_or_default\('([a-z_.]+)',\s*array\[([^\]]*)\]/g)];
  const bad = [];
  calls.forEach(c => {
    const roles = c[2].replace(/'/g, '').split(',').map(x => x.trim()).filter(Boolean).sort().join(',');
    if (roles !== rolesOn(c[1])) bad.push(c[1] + ' db=' + roles + ' app=' + rolesOn(c[1]));
  });
  ok('database role lists equal PERM_DEFS (' + calls.length + ' checks)', calls.length >= 45 && !bad.length, bad.join(' | '));
  ok('every time table gets read / insert / update / delete rules',
     ['time_entries', 'app_work_days', 'clock_sessions', 'time_events', 'time_off_requests'].every(t =>
       ['read', 'insert', 'update', 'delete'].every(a => sql.indexOf('create policy "' + t + ': ' + a + '"') >= 0)));
  ok('open "anyone signed in" rules removed', ['Auth users manage time_entries v2', 'app_work_days authenticated all', 'clock_sessions authenticated all',
     'time_events authenticated all', 'tor_active_all'].every(n => sql.indexOf('drop policy if exists "' + n + '"') >= 0));
  ok('"mine" = the row\'s PERSON NAME (a login id stamped by whoever saved it doesn\'t make it mine)',
     /"time_entries: read"[^;]*?lower\(btrim\(tech_name\)\) = \(select app_my_name_l\(\)\)\s*\n\s*or \(tech_name is null and user_id = \(select auth\.uid\(\)\)\)/.test(sql) &&
     /"app_work_days: read"[^;]*?lower\(btrim\(tech_name\)\) = \(select app_my_name_l\(\)\)/.test(sql) && !/\bor user_id = \(select auth\.uid\(\)\)\n/.test(sql));
  ok('a lead reads only the team shifts HE added (no teammate hour history)', /time\.clockteam[^;]*?\n\s*and lower\(btrim\(added_by\)\) = \(select app_my_name_l\(\)\)\) \);/.test(sql)
     && /"app_work_days: read"[\s\S]*?coalesce\(has_manual_entries, false\) and work_date >= current_date - 1\) \);/.test(sql));
  ok('a person adds only their own CLOCK line (manual hours need the crew clock or the office)', /"time_entries: insert"[\s\S]*?coalesce\(is_manual, false\) = false/.test(sql));
  ok('saved times are the office\'s: guard keeps times / person / approval / deleted / manual flag (logged)',
     /fn_time_entry_guard[\s\S]*time\.correct[\s\S]*new\.is_manual := old\.is_manual[\s\S]*coalesce\(old\.is_manual, false\) = false[\s\S]*lower\(btrim\(old\.added_by\)\) = public\.app_my_name_l\(\)[\s\S]*'Time change refused/.test(sql));
  ok('day records: minutes / approval / lock stay as they were without Edit Time Corrections (crew clock may rebuild an open manual day)',
     /fn_work_day_guard[\s\S]*new\.approved := old\.approved[\s\S]*v_crew := coalesce\(old\.has_manual_entries, false\)[\s\S]*new\.total_paid_mins := old\.total_paid_mins/.test(sql));
  ok('locked day needs Edit Time Corrections, processed + sealed day needs Unlock Processed Payroll — both tables',
     /function public\.app_day_state[\s\S]*payrollLog[\s\S]*return 2[\s\S]*return 1/.test(sql) &&
     /fn_sealed_day_guard[\s\S]*payroll\.unlock[\s\S]*time\.correct/.test(sql) &&
     /create trigger trg_te_sealed before insert or update or delete on public\.time_entries/.test(sql) &&
     /create trigger trg_wd_sealed before insert or update or delete on public\.app_work_days/.test(sql));
  ok('locked-day check reads note_locked only for day records (a time entry has none — it errored instead of keeping, found live 12/07)',
     /tg_table_name = 'app_work_days' and v_state = 1 then[\s\S]*?\(to_jsonb\(old\)->>'note_locked'\)::boolean/.test(sql) && !/and not coalesce\(old\.note_locked, false\) then\s*\n\s*return new;/.test(sql));
  ok('time off: a non-approver\'s request is always pending; approve / deny / advance need Approve Time Off',
     /fn_time_off_guard[\s\S]*leave\.approve[\s\S]*new\.status := 'pending'[\s\S]*return old;/.test(sql));
  ok('per diem = the office (Per-Diem Page)', /"per_diem: all"[\s\S]*page\.perdiem/.test(sql) && /"per_diem_payments: all"[\s\S]*page\.perdiem/.test(sql));
  ok('role-NAME soft-delete guard replaced by the matrix', /drop trigger if exists trg_guard_time_entry_delete/.test(sql));
  ok('check row documented', /expect: 4 \| 4 \| 4 \| 4 \| 4 \| 2 \| 0 \| true \| true \| true/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

const cases = m.buildCases({});
const f = (t, a, role, flags) => cases.find(c => c.t === t && c.a === a && c.role === role && !c.ov &&
  ['assigned', 'added', 'manual', 'closed', 'state'].every(k => (c[k] || undefined) === ((flags || {})[k] || undefined)));
ok('Joe 12/07 (1): a tech can\'t change his own saved time; the office can',
   !f('time_entries', 'times_change', 'helper_tech', { assigned: true, manual: true, closed: true }).expect &&
   f('time_entries', 'times_change', 'back_office', { assigned: true, manual: true, closed: true }).expect &&
   !f('app_work_days', 'minutes_change', 'lead_tech', { assigned: true }).expect);
ok('…but his own clock line still closes at clock-out', f('time_entries', 'times_change', 'helper_tech', { assigned: true }).expect);
ok('Joe 12/07 (2): a lead sees live status + the shifts he clocks, not teammates\' history',
   f('clock_sessions', 'select', 'lead_tech').expect && f('time_entries', 'select', 'lead_tech', { added: true }).expect &&
   !f('time_entries', 'select', 'lead_tech').expect && !f('app_work_days', 'select', 'lead_tech').expect &&
   f('time_entries', 'times_change', 'lead_tech', { added: true, manual: true }).expect &&
   !f('time_entries', 'times_change', 'lead_tech', { added: true, manual: true, closed: true }).expect);
ok('Joe 12/07 (3): a sealed day needs Unlock Processed Payroll (even for managers), a locked day needs Edit Time Corrections',
   !f('time_entries', 'times_change', 'manager', { assigned: true, state: 'sealed' }).expect && f('time_entries', 'times_change', 'owner', { assigned: true, state: 'sealed' }).expect &&
   !f('time_entries', 'times_change', 'lead_tech', { assigned: true, state: 'locked' }).expect && f('time_entries', 'times_change', 'back_office', { assigned: true, state: 'locked' }).expect);
ok('time off: techs request their own, only approvers approve; per diem is office-only',
   f('time_off_requests', 'insert', 'helper_tech', { assigned: true }).expect && !f('time_off_requests', 'tor_approve', 'helper_tech', { assigned: true }).expect &&
   !f('time_off_requests', 'tor_insert_approved', 'lead_tech', { assigned: true }).expect && !f('per_diem', 'select', 'lead_tech', { assigned: true }).expect);
ok('another person\'s row stamped with my login id is not mine', !cases.find(c => c.t === 'time_entries' && c.a === 'select' && c.role === 'helper_tech' && c.stamped).expect &&
   !cases.find(c => c.t === 'time_entries' && c.a === 'update' && c.role === 'lead_tech' && c.stamped).expect);
ok('per person: manager granted Unlock Processed Payroll, a tech granted corrections / approvals, a lead switched off the crew clock',
   cases.find(c => c.a === 'times_change' && c.role === 'manager' && c.ov && c.ov['payroll.unlock']).expect === true &&
   cases.find(c => c.a === 'times_change' && c.role === 'helper_tech' && c.ov && c.ov['time.correct']).expect === true &&
   cases.find(c => c.a === 'times_change' && c.role === 'lead_tech' && c.ov && c.ov['time.clockteam'] === false).expect === false);

const _paP = __dirname + '/../migrations/r424-perm-audit-time-STAGING.sql';
const pa = fs.existsSync(_paP) ? fs.readFileSync(_paP, 'utf8') : '';   // r432: .sql never ships — CI has no copy
if (pa) {
ok('perm_audit (staging only) knows the time rows + actions', /RUN ON: STAGING only/.test(pa) &&
   ['times_change', 'minutes_change', 'approve_day', 'tor_approve', 'tor_insert_approved'].every(a => pa.indexOf("a = '" + a + "'") >= 0) &&
   /perm_audit__time_state[\s\S]*payrollLog/.test(pa));
} else console.log('  (SQL file not in this copy — database checks skipped)');

const wt = R('js/worktracking.js'), fld = R('js/field.js');
ok('time-off form: name locked to yourself without Approve Time Off; own request carries the login id; a cloud refusal is shown',
   /nm\.readOnly = !_torForOthers/.test(wt) && /hasPermission\('leave\.approve'\) && _torMe\) name = _torMe/.test(wt) &&
   /_newTor\.techId = _currentUser\.id/.test(wt) && /Time off request was NOT saved to the cloud/.test(wt));
ok('time-entry WO list follows Edit Time Corrections, not job titles', /var isAdmin2 = \(typeof hasPermission==='function'\) \? hasPermission\('time\.correct'\)/.test(fld));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
