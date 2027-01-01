// r432 — every work-order status change is recorded by the DATABASE (who, from, to, when); the WO shows a Status history;
// reading the audit log is office-only (audit.view). Joe 2026-12-08 12:19 AM.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), wo = R('js/workorders.js'), disp = R('js/dispatch.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r432 status history in the database + audit log office-only ──');

// the app no longer writes its own status line (the database does), but every path still calls the one function
const fnBody = core.slice(core.indexOf('function auditWOStatus('), core.indexOf('}', core.indexOf('function auditWOStatus(')) + 1);
ok('auditWOStatus writes nothing (the database records status changes)', !/auditLog\(/.test(fnBody), fnBody);
// r721: tech changes are now recorded by the database too (the Techs box, before → after); other events still use auditLog
ok('other audit events still go through auditLog', /auditLog\('time_entry_'/.test(core) && /recorded by the database \(r721\)/.test(core));

// permission key = same defaults as the database array (rule 70)
const pd = disp.match(/\{key:'audit\.view'[^}]*defaults:\{([^}]*)\}/);
const on = pd ? pd[1].split(',').map(s => s.split(':')).filter(x => x[1].trim() === '1').map(x => x[0].trim()).sort() : [];
ok('audit.view in the one matrix: owner, manager, back office', JSON.stringify(on) === JSON.stringify(['back_office', 'manager', 'owner']), on.join(','));

// the database file (checked where it exists — .sql never ships)
const sqlP = __dirname + '/../migrations/r432-status-history-and-audit-read.sql';
if (fs.existsSync(sqlP)) {
  const sql = fs.readFileSync(sqlP, 'utf8');
  const arr = (sql.match(/app_perm_or_default\('audit\.view', array\[([^\]]*)\]\)/) || [, ''])[1].replace(/'/g, '').split(',').map(s => s.trim()).sort();
  ok('database read rule uses the same roles as the matrix', JSON.stringify(arr) === JSON.stringify(on), arr.join(','));
  ok('RUN ON header', /^-- RUN ON: BOTH/.test(sql));
  ok('trigger fires on a status change only, after the row is saved', /after update of status on public\.work_orders/.test(sql) && /NEW\.status is not distinct from OLD\.status then return NEW/.test(sql));
  ok('records who (login + name), from, to, when', /auth\.uid\(\)/.test(sql) && /to_json\(OLD\.status\)/.test(sql) && /to_json\(NEW\.status\)/.test(sql) && /now\(\)/.test(sql));
  ok('no second line when another database rule changed it (time-logged auto-open writes its own)', /pg_trigger_depth\(\) > 1 then return NEW/.test(sql));
  ok('a logging problem never blocks the save', /exception when others then\s*\n\s*raise warning/.test(sql));
  ok('writing stays open (only the read policy changes)', !/policy "probid_audit insert"/.test(sql));
  ok('check row documented', /expect: true \| true \| 1 \| true/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

// the WO screen
ok('WO screen has a Status history box', /id="wo-status-history"/.test(html) && /id="wo-status-history-body"/.test(html));
ok('history shows only with audit.view', /hasPermission\('audit\.view'\)/.test(wo.slice(wo.indexOf('async function _woLoadStatusHistory'))));
ok('history loads when a WO opens; a new WO hides the last one', /_woLoadStatusHistory\(wo\.id\)/.test(wo) && /_woLoadStatusHistory\(null\)/.test(wo));
ok('history reads that one WO\'s status lines, newest first', /\.eq\('record_id', woId\)\.eq\('event','wo_status_changed'\)\.order\('created_at', \{ ascending:false \}\)/.test(wo));
ok('a late answer for a WO no longer open is ignored', /getAttribute\('data-woid'\) !== woId\) return/.test(wo));
ok('names and statuses are escaped', /escHtml\(r\.actor_name/.test(wo) && /escHtml\(from/.test(wo));
ok('Audit Log page explains the permission instead of an empty list', /See Audit Log & Status History/.test(core.slice(core.indexOf('async function loadAuditLogFromCloud'))));

// render a history like the app does (values stored JSON-quoted by the database, plain by the time rule)
const hv = new Function(wo.slice(wo.indexOf('function _woHistVal'), wo.indexOf('\n', wo.indexOf('function _woHistVal'))) + '; return _woHistVal;')();
ok('reads both stored forms of a status', hv('"Open -- Ready For Office-Review"') === 'Open -- Ready For Office-Review' && hv('Scheduled') === 'Scheduled' && hv(null) === '');

ok('build r432 everywhere', /APP_BUILD = 'v9 · r(43[2-9]|4[4-9]\d|[5-9]\d\d)'/.test(html) && /SHELL_VERSION = 'r(43[2-9]|4[4-9]\d|[5-9]\d\d)'/.test(sw) && /js\/workorders\.js\?v=r(43[2-9]|4[4-9]\d|[5-9]\d\d)/.test(html));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
