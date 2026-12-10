// r454 — fixes from the Eric Test run on prod (2026-12-09): customer hand-over can't be undone by a late download,
// a new quote from a contact follows the customer's company, the staff list is written only by Manage Team people
// (and is in the permission answer key), the header shows the person's home company letterhead.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), q = R('js/quotes.js'), au = R('js/auth.js'), wt = R('js/worktracking.js'), sw = R('sw.js'), ix = R('index.html');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r454 Eric-run fixes ──');

// 1. hand-over vs a late download (behaviour: run the real coReassignCustomers + the real newest-wins merge)
const grab = (src, name) => { const i = src.indexOf('async function ' + name + '(') >= 0 ? src.indexOf('async function ' + name + '(') : src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } } };
const before = { id:'c1', name:'A', assignedTo:'joe', updatedAt:'2026-12-10T01:56:07Z' };
const DB = { customers:[ Object.assign({}, before) ] };
const sb = { from: () => ({ update: () => ({ in: () => ({ select: async () => ({ data:[{ id:'c1', assigned_to:'eric', updated_at:'2026-12-10T01:57:20Z' }] }) }) }) }) };
const reassign = new Function('DB','_sb','coCanReassign','auditLog','coPersonName','saveDB','_officeHashFor','_markConfirmed', grab(core, 'coReassignCustomers') + '; return coReassignCustomers;')
  (DB, sb, () => true, () => {}, x => x, () => {}, () => 'h', () => {});
const lww = new Function(grab(au, '_tsMs') + ';' + grab(au, '_lwwMerge') + '; return _lwwMerge;')();
(async () => {
  const r = await reassign(['c1'], 'eric');
  ok('hand-over updates the local copy and its "last changed" time from the database', r.changed === 1 && DB.customers[0].assignedTo === 'eric' && DB.customers[0].updatedAt === '2026-12-10T01:57:20Z');
  const merged = lww([ before ], DB.customers, []);   // a download that left before the hand-over brings the old copy back
  ok('a download that left before the hand-over no longer replaces it', merged[0].assignedTo === 'eric');
  const oldCode = grab(core, 'coReassignCustomers').replace(/if \(row\.updated_at\) c\.updatedAt = row\.updated_at;/, '');
  const DB2 = { customers:[ Object.assign({}, before) ] };
  const oldFn = new Function('DB','_sb','coCanReassign','auditLog','coPersonName','saveDB','_officeHashFor','_markConfirmed', oldCode + '; return coReassignCustomers;')
    (DB2, sb, () => true, () => {}, x => x, () => {}, () => 'h', () => {});
  await oldFn(['c1'], 'eric');
  ok('(the check fails without the fix — r453 lost the hand-over)', lww([ before ], DB2.customers, [])[0].assignedTo === 'joe');

  // 2. staff list
  ok('staff list is pushed only by people with Manage Team / Users', /var _tmCanPush = \(typeof hasPermission !== 'function'\) \|\| hasPermission\('settings\.team'\);/.test(au) && /for \(var tm of \(_tmCanPush \? \(DB\.team \|\| \[\]\) : \[\]\)\)/.test(au));
  const m = require('./perm_audit_map.js');
  const tc = m.buildCases().filter(c => c.t === 'team');
  ok('staff list is in the permission answer key (23 cases)', tc.length === 23);
  ok('answer key: everyone reads; owner/manager/back office write; estimator + techs refused',
     tc.filter(c => c.a === 'select').every(c => c.expect) &&
     tc.filter(c => c.a !== 'select' && !c.ov).every(c => c.expect === ['owner','manager','back_office'].includes(c.role)));
  ok('answer key: a per-person grant / deny of Manage Team is honoured', tc.some(c => c.ov && c.ov['settings.team'] === true && c.expect) && tc.some(c => c.ov && c.ov['settings.team'] === false && !c.expect));
  if (fs.existsSync(__dirname + '/../migrations/r454a-staff-list-locked-PROD.sql')) {
    const sql = R('migrations/r454a-staff-list-locked-PROD.sql');
    ok('database: insert/update/delete need settings.team (restrictive)', (sql.match(/as restrictive for (insert|update|delete) to authenticated/g) || []).length === 3);
    ok('database: only an owner changes a roster role (kept + logged otherwise)', /new\.role := old\.role;/.test(sql) && /po_guard_log\('team'/.test(sql));
  } else console.log('  (SQL file not in this copy — database checks skipped)');

  // 3. quote from a contact
  ok('new quote from a contact goes on the customer\'s company letterhead', /function newQuoteForContact[\s\S]{0,2000}_applyBrandPickerGate\(cust\.ownerCo\)/.test(q) && /companyLaborRate\(cust\.ownerCo, 'Standard'\)/.test(q));

  // 4. header
  ok('header uses the person\'s home company letterhead (same source as documents)', /function _coHeaderBrand\(\)[\s\S]{0,200}_brandFor\(\{ brand: coMine\(\)\.home \}\)/.test(wt));
  ok('sidebar logo follows it; settings previews keep the main logo', /sideUrl = _hb \? \(_hb\.logoDataUrl \|\| null\) : dataUrl/.test(wt) && /if \(img\) img\.src = sideUrl;/.test(wt));
  ok('company badge refreshed after sign-in and settings load', /coHeaderApply\(\); \} catch\(e\)\{\}   \/\/ r454: header follows/.test(au) && (wt.match(/coHeaderApply\(\); \}catch\(e\)\{\}   \/\/ r454/g) || []).length === 2);
  ok('no company named in the header code', !/'DCC'|'TCSS'/.test(wt.slice(wt.indexOf('function _coHeaderBrand'), wt.indexOf('function applyLogoEverywhere'))));

  ok('build r454', /SHELL_VERSION = 'r454'/.test(sw) && /APP_BUILD = 'v9 · r454'/.test(ix));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
