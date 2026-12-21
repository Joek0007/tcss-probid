// r620 — money vs payroll work (Joe 12/21): back office may run payroll; pay amounts only for owners + "Sees pay".
// Also View As polish: read-only message instead of the old-build message, no install banner, honest report wording.
const fs = require('fs');
const R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const d = R('js/dispatch.js'), py = R('js/payroll.js'), q = R('js/quotes.js'), fl = R('js/field.js'), au = R('js/auth.js'), pm = R('js/permissions.js'), ar = R('js/accessreport.js');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r620 pay money split + View As polish ──');
// behaviour: _canViewPay / _canWorkPayroll
const src = d.slice(d.indexOf('function _canViewPay'), d.indexOf('function renderPermissionsEditor'));
const mk = (u, perms) => new Function('_currentUser', 'hasPermission', src + '; return { pay: _canViewPay(), work: _canWorkPayroll() };')(u, k => !!perms[k]);
let x = mk({ role: 'owner' }, {}); ok('owner sees pay and works payroll', x.pay && x.work);
x = mk({ role: 'back_office' }, { 'payroll.view': true }); ok('back office with payroll: works payroll, no pay', x.work && !x.pay);
x = mk({ role: 'back_office', can_view_pay: true }, {}); ok('"Sees pay" on → sees pay', x.pay && x.work);
x = mk({ role: 'manager' }, { 'payroll.view': true }); ok('manager with payroll.view does NOT see pay without the toggle', !x.pay && x.work);
x = mk({ role: 'estimator' }, {}); ok('estimator: neither', !x.pay && !x.work);
const defs = new Function(d.slice(d.indexOf('var PERM_DEFS'), d.indexOf('];', d.indexOf('var PERM_DEFS')) + 2).replace(/^var PERM_DEFS\s*=/, 'return'))();
ok('payroll view/process/export default includes back office', ['payroll.view','payroll.process','payroll.export'].every(k => defs.find(p => p.key === k).defaults.back_office === 1));
ok('payroll keys can be set per person (Jordan on, Dawn off)', /var _PERM_EDITOR_EXCLUDE = \{ 'rpt\.payroll':1 \};/.test(q));
ok('Payroll tab opens for payroll work', /var canView=\(typeof _canWorkPayroll==='function'\) \? _canWorkPayroll\(\) : false;/.test(py) && /_canWorkPayroll\(\) : \(\(typeof _canViewPay/.test(fl));
ok('rate / estimated pay only for pay viewers', /\(!canMoney \? '' : rate>1\?'\$'\+rate\+'\/hr/.test(py));
ok('bonus amount hidden; bonus due still shown', /if \(r\.bonus && !canMoney\) issues\.push\('<div class="py-issue py-block">💡 Referral bonus due/.test(py));
ok('a paycheck with a bonus can only be processed by a pay viewer', /r\.needsPayViewer = !!r\.bonus && !/.test(py) && /if \(r && r\.needsPayViewer\)\{ showToast/.test(py));
ok('weekly CSV/print hides the bonus amount from non pay viewers', /'due \(amount: pay viewers\)'/.test(py));
ok('hours export no longer needs Sees pay', /function exportPayrollCSV\(\)\{\n  if \(typeof _canWorkPayroll==='function' && !_canWorkPayroll\(\)\)/.test(py));
ok('View As save says read-only (not "ProBid was updated")', /if \(window\.__PB_VIEW_AS\) \{ try \{ showToast\('View As is read-only/.test(au) && /if \(window\.__PB_VIEW_AS\) \{ showToast\('View As is read-only/.test(fl));
ok('no Add-to-Home-Screen banner in a View As tab', /if \(window\.__PB_VIEW_AS\) return;   \/\/ r620/.test(pm));
ok('report never claims "shared list"', !/shared list/.test(ar) && /'all of them'/.test(ar));
ok('report flags VoIP invoices, Recycle Bin, jobs, quote lines in full', /'voip_invoices','deleted_records','jobs','quote_approvals'/.test(ar));
const p = __dirname + '/../migrations/r620-pay-money-only-for-pay-viewers.sql';
if (fs.existsSync(p)) {
  const sql = fs.readFileSync(p, 'utf8');
  ok('file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
  ok('money = owner or Sees pay (not payroll.view)', /select coalesce\(public\.current_app_role\(\) = 'owner', false\)\s+or coalesce\(\(select p\.can_view_pay/.test(sql));
  ok('bonus amount null for non pay viewers', /case when v_pay then sum\(b\.amount\) end/.test(sql));
  ok('bonus rows: own or pay viewers', /tech_id = auth\.uid\(\) or \(public\.app_in_company\(owner_co\) and public\.app_can_view_pay\(\)\)/.test(sql));
  ok('database payroll defaults match the app (back office)', /array\['owner','manager','back_office'\]/.test(sql));
} else console.log('  (r620 SQL file not in this checkout — database checks skipped)');
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
