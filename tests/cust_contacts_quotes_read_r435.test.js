// r435 — who may READ customers, contacts, quotes (Joe 2026-12-08 1:45 AM): office + View Customers as before; a tech reads
// only the customer + contacts of work orders ASSIGNED to him; quotes only with View Quotes; edit implies read.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const auth = R('js/auth.js'), html = R('index.html'), sw = R('sw.js');
const m = require('./perm_audit_map.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r435 customers / contacts / quotes read ──');

const cases = m.buildCases({});
const sel = (t, role) => (cases.find(c => c.t === t && c.a === 'select' && c.role === role && !c.ov) || {}).expect;
ok('techs read no customer / contact they are not on (answer key)', sel('customers', 'lead_tech') === false && sel('contacts', 'helper_tech') === false);
ok('project managers + techs read no quotes; office + estimators do', sel('quotes', 'project_manager') === false && sel('quotes', 'lead_tech') === false && sel('quotes', 'estimator') === true && sel('quote_line_items', 'back_office') === true);
const pc = cases.find(c => c.t === 'customers' && c.a === 'update' && c.role === 'helper_tech' && c.ov && c.ov['cust.edit']);
ok('a tech granted Edit Customers alone can edit (edit implies read)', pc && pc.expect === true && /select: ANY\('cust\.view', 'cust\.edit'\)/.test(R('tests/perm_audit_map.js')));

const sqlP = __dirname + '/../migrations/r435-customers-contacts-quotes-read.sql';
if (fs.existsSync(sqlP)) {
  const sql = fs.readFileSync(sqlP, 'utf8');
  ok('RUN ON header (both, staging first)', /^-- RUN ON: BOTH/.test(sql));
  ok('"assigned" = login id or name, same as the work-order rule; worked out once per query', /assigned_tech_ids @> array\[\(select auth\.uid\(\)\)::text\]/.test(sql) && /assigned_techs @> array\[\(select public\.app_my_name\(\)\)\]/.test(sql) && /any\(coalesce\(\(select public\.app_my_wo_customer_ids\(\)\), '\{\}'::uuid\[\]\)\)/.test(sql));
  ok('helpers bypass work-order rules (no policy loop) and are not callable without sign-in', /security definer/.test(sql) && /revoke all on function public\.app_my_wo_customer_ids\(\) from public, anon/.test(sql));
  ok('indexes for assigned work orders', /using gin \(assigned_tech_ids\)/.test(sql) && /using gin \(assigned_techs\)/.test(sql));
  ok('the "anyone signed in" and "has an approval token" read rules are dropped', ['customers: all can read', 'contacts: all can read', 'quotes: all can read', 'quotes: select', 'Public can read quotes by approval token', 'quote_line_items: all can read'].every(n => sql.indexOf('drop policy if exists "' + n + '"') >= 0));
  ok('read keys use the same default roles as the matrix', /'cust\.view', array\['owner','manager','back_office','estimator','project_manager'\]/.test(sql) && /'quote\.view', array\['owner','manager','back_office','estimator'\]/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

ok('a tech downloads customers + contacts (the database returns only his jobs\')', /hasPermission\('page\.workorders'\)\)\);\s*\n\s*var _custAll/.test(auth));
ok('for a tech, an empty answer is real (old copies are not kept)', /cCloudComplete = custs\.length > 0 \|\| !_custAll/.test(auth) && /ctCloudComplete = conts\.length > 0 \|\| !_custAll/.test(auth));
ok('the device keeps a tech\'s job customers (r433 list allows page.workorders)', /view: \['cust\.view', 'cust\.edit', 'page\.workorders'\]/.test(auth) && /\[\]\.concat\(g\.view\)\.some/.test(auth));
ok('crew-clock day records limited to yesterday…today', /d >= _ydayIso && d <= _todayIso/.test(auth));
ok('build r435 everywhere', /APP_BUILD = 'v9 · r(43[5-9]|4[4-9]\d|[5-9]\d\d)'/.test(html) && /SHELL_VERSION = 'r(43[5-9]|4[4-9]\d|[5-9]\d\d)'/.test(sw) && /js\/auth\.js\?v=r(43[5-9]|4[4-9]\d|[5-9]\d\d)/.test(html));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
