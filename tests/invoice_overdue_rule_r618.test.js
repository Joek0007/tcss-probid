// r618 — invoice overdue alerts (Joe 12/20): Due on Receipt invoices late only N days after the invoice date (setting,
// default 30); Net terms late the day after the due date; one more alert at 30 / 60 / 90 days late; no burst for old ones.
const fs = require('fs');
const R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const html = R('index.html'), wt = R('js/worktracking.js'), sg = R('js/settingsave.js'), nr = R('js/notifrules.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r618 invoice overdue rule ──');
ok('Settings box for Due on Receipt days (default 30, min 1)', /id="s-inv-late-days" type="number" value="30" min="1"/.test(html));
ok('box belongs to the main Save Settings group', /'s-inv-late-days'/.test(sg));
ok('saved as invoiceDueOnReceiptDays, never below 1', /invoiceDueOnReceiptDays:Math\.max\(1, parseInt\(gv\('s-inv-late-days'\),10\)\|\|30\)/.test(wt));
ok('loaded back into the box (30 when unset)', /sv\('s-inv-late-days', \(parseInt\(s\.invoiceDueOnReceiptDays,10\)>0/.test(wt));
ok('built-in rule text shows how late ({comment})', /past due \(was due \{due_date\}\)\. \{comment\}/.test(nr));
const p = __dirname + '/../migrations/r618-invoice-overdue-rule.sql';
if (fs.existsSync(p)) {
  const sql = fs.readFileSync(p, 'utf8');
  ok('file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
  ok('Due on Receipt = invoice date + setting days', /~\* 'receipt'[\s\S]*\+ p_days/.test(sql));
  ok('sweep reads the setting (default 30)', /settings_json->>'invoiceDueOnReceiptDays'[\s\S]*, 30\)/.test(sql));
  ok('30 / 60 / 90 day steps, one key each', /when r\.days_late >= 90 then 90 when r\.days_late >= 60 then 60 when r\.days_late >= 30 then 30 else 0/.test(sql) && /'late'\|\|v_b\|\|':'/.test(sql));
  ok('first alert keeps the old key (Net terms never re-fire)', /when v_b = 0 then 'due:'/.test(sql));
  ok('old invoices marked for their current step (no burst)', /insert into public\.notif_date_log[\s\S]*where x\.days_late >= 30\s+on conflict do nothing/.test(sql));
  ok('check query included', /would_burst/.test(sql));
} else console.log('  (r618 SQL file not in this checkout — database checks skipped)');
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
