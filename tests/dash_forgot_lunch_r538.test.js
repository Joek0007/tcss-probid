// r538 — the dashboard's "Needs your attention" counts forgotten clock-outs and open lunch flags (Story 5: both were missing),
// and Payroll's forgot / cut-off notes go away once the office has locked the day.
const fs = require('fs'), path = require('path');
const AT = fs.readFileSync(path.join(__dirname, '..', 'js', 'attention.js'), 'utf8');
const P = fs.readFileSync(path.join(__dirname, '..', 'js', 'payroll.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
let items = null;
try {
  const src = AT.slice(AT.indexOf("attnRegister({ key:'clockexc'"));
  const i0 = src.indexOf('items:function(){') + 'items:function(){'.length, i1 = src.indexOf('return out;', i0) + 'return out;'.length;
  const body = src.slice(i0, i1);
  items = new Function('var DB={ lunchFlags:[{techName:"TCSS Tech #1",status:"pending_review"},{techName:"Test Tech",status:"resolved"}] };' +
    'function _can(){ return true; } function _day(d){ return d; } function _goTs(){}' +
    'function clockExceptionsList(){ return [{kind:"missing",name:"A"},{kind:"forgot",name:"TCSS Tech #1"},{kind:"forgot",name:"Test Office"}]; }' +
    body)();
} catch(e){ console.log('  (could not run items: ' + e.message + ')'); }
ok(items && items.some(x => /2 forgotten clock-outs to check/.test(x.title)), 'forgotten clock-outs are listed');
ok(items && items.some(x => /1 lunch flag to resolve/.test(x.title) && /TCSS Tech #1/.test(x.sub)), 'open lunch flags are listed (resolved ones are not)');
ok(/\|\| d\.dayLocked\) return;   \/\/ r538/.test(P), 'Payroll notes skip a locked day');
console.log((fail ? '✗' : '✓') + ' dash_forgot_lunch_r538: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
