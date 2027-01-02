// r734: Date opened + "Receipt corrected"
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond){ if (cond) { pass++; console.log('  \u2713 ' + name); } else { fail++; console.log('  \u2717 ' + name); } }
const WO = fs.readFileSync(path.join(root,'js','workorders.js'),'utf8');
const AH = fs.readFileSync(path.join(root,'js','audithistory.js'),'utf8');
ok('manual move to the work-started status fills Date opened when empty', /if \(!dateOpened && typeof _woWorkStartedId === 'function' && status && status === _woWorkStartedId\(\)\) dateOpened = today;/.test(WO));
ok('an existing Date opened is still kept (r722)', /_existingWO && _existingWO\.dateOpened\) \? _existingWO\.dateOpened : null/.test(WO));
ok('the fill comes AFTER the keep-existing line', WO.indexOf('status === _woWorkStartedId()) dateOpened = today') > WO.indexOf('_existingWO.dateOpened : null'));
ok('po_receiving_correct reads "Receipt corrected"', /po_receiving_correct:'Receipt corrected'/.test(AH));
const sqlp = path.join(root,'..','sql','r734_wo_date_opened.sql');
if (fs.existsSync(sqlp)) {
  const S = fs.readFileSync(sqlp,'utf8');
  ok('SQL: date filled whatever the status, only when empty', /set date_opened = to_char\(now\(\) at time zone v_tz, 'YYYY-MM-DD'\), updated_at = now\(\)\s+where id = p_wo and coalesce\(btrim\(date_opened\),''\) = ''/.test(S));
  ok('SQL: guard keeps an existing Date opened on a blank save', /new\.date_opened := old\.date_opened/.test(S) && /before update on public\.work_orders/.test(S));
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
