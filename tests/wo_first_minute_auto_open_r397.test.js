// r397 (Joe 2026-12-06 12:14 AM): "however time gets onto a work order … from the minute time is put against it, show it
// as open — automatic". The database rule (fn_wo_auto_open + triggers on time_entries / clock_sessions / time_events /
// wo_labor / wo_field_logs) was proven on staging by a self-undoing test: clock-in, clock entry on a Scheduled WO, manual
// office entry by job_id, clock event, labor, field log, lower-case 'new' → Open- "In Progress" + date opened + audit;
// zero minutes and a later status unchanged.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const wo = R('js/workorders.js'), disp = R('js/dispatch.js'), html = R('index.html'), sw = R('sw.js');
const sqlPath = __dirname + '/../migrations/r397-wo-first-minute-auto-open-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r397 work order opens on the first minute ──');
var DB = { workOrders: [], woSettings: null }, toasts = [], pushed = [], audits = [];
var WO_STATUSES; eval(wo.slice(wo.indexOf('var WO_STATUSES'), wo.indexOf('];', wo.indexOf('var WO_STATUSES')) + 2).replace('var WO_STATUSES', 'WO_STATUSES'));
var document = { getElementById: () => null, createElement: () => ({}) };
function saveDB(){} function _pushWOToCloud(w){ pushed.push(w.id + ':' + w.status); } function showToast(m){ toasts.push(m); } function renderWorkOrders(){}
function auditWOStatus(id, n, a, b){ audits.push(a + '→' + b); } function getTodayISO(){ return '2026-12-06'; }
var _sb = null, _currentUser = null;
['_getWOStatuses','_inProgressStatusId','_ensureWOAutoOpenSeed','_woNotStartedIds','_woWorkStartedId','autoPromoteWOStatus']
  .forEach(n => eval(fn(wo, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));
ok('default status list: NEW + Scheduled = not started, Open- "In Progress" = work started', WO_STATUSES.filter(s => s.notStarted).map(s => s.id).join() === 'NEW,Scheduled' && WO_STATUSES.filter(s => s.workStarted).map(s => s.id).join() === 'Open- "In Progress"');
// a saved list from before the flags
DB.woSettings = { statuses: [{ id: 'NEW', open: true }, { id: 'Scheduled', open: true }, { id: 'Open- "In Progress"', open: true, mobile: true }, { id: 'Open -- Waiting on Customer', open: true }] };
_ensureWOAutoOpenSeed();
ok('one-time seed flags a saved list that predates the flags (NEW, Scheduled → not started; in-progress → work started)', DB.woSettings.statuses[0].notStarted && DB.woSettings.statuses[1].notStarted && DB.woSettings.statuses[2].workStarted && !DB.woSettings.statuses[3].notStarted && DB.woSettings._autoOpenSeeded);
DB.woSettings = { statuses: [{ id: 'NEW', open: true, notStarted: false }, { id: 'Scheduled', open: true, notStarted: true }, { id: 'Started', open: true, workStarted: true }] };
_ensureWOAutoOpenSeed();
ok('the seed never overrides a choice already made (NEW un-flagged stays un-flagged)', DB.woSettings.statuses[0].notStarted === false);
DB.workOrders = [{ id: 'a', status: 'Scheduled' }, { id: 'b', status: 'NEW' }, { id: 'c', status: 'Started' }];
autoPromoteWOStatus('a'); autoPromoteWOStatus('b'); autoPromoteWOStatus('c');
ok('app rule follows the flags: Scheduled → the work-started status; NEW (un-flagged here) untouched; never backward', DB.workOrders[0].status === 'Started' && DB.workOrders[1].status === 'NEW' && DB.workOrders[2].status === 'Started' && pushed.length === 1 && audits[0] === 'Scheduled→Started');
DB.woSettings = { statuses: [{ id: 'NEW' }, { id: 'In Progress', mobile: true }] };   // no flags at all, not seeded
ok('with no flags at all it keeps today\'s behaviour (NEW → in progress)', _woNotStartedIds().join() === 'new' && _woWorkStartedId() === 'In Progress');
ok('the old inline NEW-only copies with a hard-coded status name are gone; one rule (autoPromoteWOStatus)', !/setWOStatus\(woRec,'Open- "In Progress"'/.test(wo) && !/setWOStatus\(wo,'Open- "In Progress"'/.test(wo));
ok('the work timer opens the WO at START (first minute counts), not when stopped', /_woTimerStart = Date\.now\(\);\s*\n\s*if \(_woCurrentId\) autoPromoteWOStatus\(_woCurrentId\);/.test(fn(wo, 'woStartTimer')));
ok('seed runs where the list is used (WO list, field job list, status editor)', /_ensureWOAutoOpenSeed\(\);  \/\/ r397/.test(wo) && /_ensureWOAutoOpenSeed\(\);   \/\/ r397\n/.test(wo) && /_ensureWOAutoOpenSeed === 'function'\) _ensureWOAutoOpenSeed\(\)/.test(disp));
ok('status editor: Not started column (r443: Work started column removed — the built-in In Progress is it); one work-started status at a time', />Not started<\/th>/.test(disp) && !/>Work started<\/th>/.test(disp) && /updateWOStatusAutoOpen\('\+i\+',\\'notStarted\\'/.test(disp) && /if \(flag === 'workStarted' && val\) s\.forEach\(function\(x, j\)\{ if \(j !== idx && x\) x\.workStarted = false; \}\);/.test(fn(disp, 'updateWOStatusAutoOpen')));
var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
ok('new global functions declared exactly once (rule 69)', ['_ensureWOAutoOpenSeed','_woNotStartedIds','_woWorkStartedId','updateWOStatusAutoOpen'].every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));
ok('build r397: dispatch + workorders tokens, APP_BUILD, SHELL_VERSION', /js\/dispatch\.js\?v=r(39[7-9]|[4-9]\d\d)/.test(html) && /js\/workorders\.js\?v=r(39[7-9]|[4-9]\d\d)/.test(html) && /APP_BUILD = 'v9 · r\d+'/.test(html) && /SHELL_VERSION = 'r\d+'/.test(sw));
if (sql) {
  ok('SQL says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
  ok('the database rule reads the FLAGS from the configured list — no status names in its logic', /x->>'notStarted'\) in \('true','1'\)/.test(sql) && /x->>'workStarted'\) in \('true','1'\)/.test(sql) && !/'NEW'|'Scheduled'/.test(sql.slice(0, sql.indexOf('-- Seed the two flags'))));
  ok('only from a not-started status; date opened if empty (company time zone); audit row', /<> all\(v_from\)/.test(sql) && /date_opened = coalesce\(nullif/.test(sql) && /time_zone from public\.lead_settings/.test(sql) && /'Automatic — time logged'/.test(sql));
  ok('every way time arrives has a trigger: time entries, clock sessions, clock events, labor, field logs', ['public.time_entries','public.clock_sessions','public.time_events','public.wo_labor','public.wo_field_logs'].every(t => new RegExp('create trigger trg_wo_auto_open[^;]*on ' + t.replace('.', '\\.')).test(sql)));
  ok('zero time does not count; deleted entries do not count', /NEW\.clock_in is null and coalesce\(NEW\.total_mins,0\) <= 0 and coalesce\(NEW\.total_hours,0\) <= 0/.test(sql) && /coalesce\(NEW\.deleted,false\) or NEW\.deleted_at is not null/.test(sql));
  ok('server-only functions', /revoke all on function public\.fn_wo_auto_open\(text,text\) from public, anon, authenticated;/.test(sql));
  ok('flag seed only when no flag exists yet (never overrides)', /not exists \(select 1 from jsonb_array_elements\(c\.settings_json->'_woSettings'->'statuses'\) x where x \? 'notStarted' or x \? 'workStarted'\)/.test(sql));
} else console.log('  (SQL file not shipped here — database checks skipped)');
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
