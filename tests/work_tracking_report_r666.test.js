// r666 — two things found in the live r665 run: the Email button showed for a lead tech the server refuses, and the
// attachment name used the UTC date (Dec 26) under a report saying week ending Dec 25.
const fs = require('fs'), path = require('path'), vm = require('vm');
const rpt = fs.readFileSync(path.join(__dirname, '..', 'js', 'wtreport.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
console.log('r666 progress report — Email follows the permission, local-date file name');
const perms = {}; const ctx = { console, Date, Math, JSON, String, Number, Array, Object, hasPermission: k => !!perms[k], showToast: () => { ctx.toasted = true; } };
vm.createContext(ctx);
vm.runInContext('var WT_PHASES=[];\n' + rpt, ctx);
ok(typeof ctx.wtReportCanEmail === 'function', 'one rule for who may email a report');
ok(ctx.wtReportCanEmail() === false, 'lead tech (no wt.viewall, no wt.create): no Email');
perms['wt.create'] = true; ok(ctx.wtReportCanEmail() === true, 'can set up projects: Email');
delete perms['wt.create']; perms['wt.viewall'] = true; ok(ctx.wtReportCanEmail() === true, 'sees all projects: Email');
ok(/\(wtReportCanEmail\(\) \? '<button[^']*wtReportEmailOpen\(\)/.test(rpt), 'the Email button is drawn only when allowed');
delete perms['wt.viewall']; ctx.toasted = false; ctx.wtReportEmailOpen(); ok(ctx.toasted === true, 'opening the email window without permission is refused with a message');
// 11:59 PM local on Dec 25 in New York = Dec 26 UTC: the name must say Dec 25
const d = new Date(2026, 11, 25, 23, 59);
ok(ctx._wtRptLocalYmd(d) === '2026-12-25', 'local date helper gives the day on the wall');
const fn = vm.runInContext('wtReportFileName', ctx).toString();
ok(/_wtRptLocalYmd\(new Date\(\)\)/.test(fn) && !/toISOString/.test(fn), 'file name uses the local date, not UTC');

// dashboard: Avg Project % and Project Progress repaint once projects + roll-up arrive (live: "—" until renderDash ran again)
const rep = fs.readFileSync(path.join(__dirname, '..', 'js', 'reports.js'), 'utf8');
ok(/_wtAvgPaint\(\);\n  _dashWtWhenReady\(_wtAvgPaint\);/.test(rep) && /_wtRender\(\);\n    _dashWtWhenReady\(_wtRender\);/.test(rep), 'both dashboard Work Tracking pieces repaint when the data is in');
(async () => {
  const i = rep.indexOf('function _dashWtWhenReady'); let d = 0, j = rep.indexOf('{', i), k = j; for (; k < rep.length; k++) { if (rep[k] === '{') d++; else if (rep[k] === '}') { d--; if (!d) break; } }
  const c2 = { DB: { wtProjects: [] }, setTimeout: (f) => { c2.q.push(f); }, q: [], calls: 0 };
  let rollup = null; c2.wtLoadRollup = () => Promise.resolve(rollup);
  vm.createContext(c2); vm.runInContext(rep.slice(i, k + 1), c2);
  let painted = 0; c2._dashWtWhenReady(() => painted++);
  await new Promise(r => setImmediate(r));
  ok(painted === 0 && c2.q.length === 1, 'roll-up not in yet: nothing painted, tries again');
  rollup = { p1: {} }; c2.q.shift()(); await new Promise(r => setImmediate(r));
  ok(painted === 1 && c2.q.length === 1, 'roll-up in but projects not loaded: paints and tries again');
  c2.DB.wtProjects = [{ id:'p1' }]; c2.q.shift()(); await new Promise(r => setImmediate(r));
  ok(painted === 2 && c2.q.length === 0, 'both in: final paint, stops');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
