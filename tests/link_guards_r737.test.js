// r737: Build 2 of the link-integrity plan — the database refuses a record that points at a missing one;
// the app must say so in plain words (the record stays on the device and retries).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond){ if (cond) { pass++; console.log('  \u2713 ' + name); } else { fail++; console.log('  \u2717 ' + name); } }
const A = fs.readFileSync(path.join(root,'js','auth.js'),'utf8');
const i = A.indexOf('function _pushErrPlain('); const j = A.indexOf('\n}', i);
const src = A.slice(i, j + 2);
const _pushErrPlain = new Function(src + '; return _pushErrPlain;')();
const a = _pushErrPlain('Work order WO-1: link_missing: its customer is not saved yet (work_orders.customer_id = abc)');
ok('a refused link names the missing record in plain words', a === "Work order WO-1 (its customer isn't in the cloud yet or was deleted; it retries on its own once that is saved)");
const b = _pushErrPlain('Part: link_missing: its work order is not saved yet (wo_parts.wo_id = x)');
ok('works for any parent word (work order)', /its work order isn't in the cloud yet/.test(b));
ok('no database codes or column names reach the person', !/wo_parts|link_missing|= x/.test(b));
ok('taken account # wording unchanged', /already used by another customer/.test(_pushErrPlain('C: dup customers_account_number_uidx')));
ok('the sync summary uses the plain words', /_pushErrors\.slice\(0,3\)\.map\(_pushErrPlain\)/.test(A));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
