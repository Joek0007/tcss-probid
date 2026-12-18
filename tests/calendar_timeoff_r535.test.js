// r535 — the Calendar shows approved time off (on the scheduled workdays it covers) and company holidays (Story 5 step 3).
const fs = require('fs'), path = require('path');
const C = fs.readFileSync(path.join(__dirname, '..', 'js', 'calendar.js'), 'utf8');
const PY = fs.readFileSync(path.join(__dirname, '..', 'js', 'payroll.js'), 'utf8');
const H = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const pyMod = { exports: {} }; new Function('module', 'window', 'document', PY)(pyMod, undefined, undefined);
const py = pyMod.exports;
const els = { 'cal-grid': { innerHTML: '' }, 'cal-month-label': { textContent: '' } };
const run = new Function('ctx', 'var document={getElementById:function(i){return ctx.els[i]||null;}}; var DB=ctx.DB, escHtml=function(s){return String(s);};' +
  'var payrollCfg=function(){return ctx.py.payrollCfg({});}; var companyHolidaysInRange=ctx.py.companyHolidaysInRange;' +
  C + '; _calYear=2026; _calMonth=10; renderCalendar(); return ctx.els["cal-grid"].innerHTML;');
const html = run({ els, py, DB: { quotes: [], jobs: [], timeOffRequests: [
  { id: 'a', techName: 'Test Tech', type: 'pto', startDate: '2026-11-25', endDate: '2026-11-27', status: 'approved' },
  { id: 'b', techName: 'Pending Pat', type: 'vacation', startDate: '2026-11-10', endDate: '2026-11-10', status: 'pending' } ] } });
const pto = (html.match(/🏖 Test Tech · PTO/g) || []).length;
ok(pto === 2, 'PTO 11/25–11/27 shows on its 2 workdays, not on Thanksgiving (' + pto + ')');
ok(/🎉 Thanksgiving/.test(html), 'Thanksgiving shows as a holiday');
ok(!/Pending Pat/.test(html), 'a pending request is not shown');
ok(/id="cal-show-timeoff" checked onchange="renderCalendar\(\)"/.test(H), 'Time Off & Holidays switch on the Calendar page');
ok(/js\/calendar\.js\?v=r[0-9]+/.test(H), 'calendar.js token present');
console.log((fail ? '✗' : '✓') + ' calendar_timeoff_r535: ' + pass + ' passed, ' + fail + ' failed');
if (fail) console.log(html.slice(0,600)); process.exit(fail ? 1 : 0);
