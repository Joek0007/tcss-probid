// r682 Job Profit report — runs the REAL maths from js/jobprofit.js on rows shaped like job_profit_report returns them
// (rule 205), plus wiring checks: the tab, the key, the Settings box, the Close Out form is gone.
'use strict';
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const jp = require('../js/jobprofit.js');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
const near = (a, b) => Math.abs(a - b) < 0.006;

// Rows exactly as the server sends them (numerics arrive as numbers or strings; missing sides are null)
const full = { wo_id: 'w1', wo_number: 'WO-1', customer_name: 'Acme', owner_co: 'TCSS', job_date: '2026-12-01', quote_number: 'Q-1',
  quoted_price: 10000, quoted_hours: 40, invoiced: 10500, labor_hours: 50, labor_cost: 2000, hours_no_rate: 0,
  parts_cost: 3000, expenses: 500, per_diem: 300, total_cost: 5800, profit: 4700, margin_pct: 44.8 };
const noInv = { wo_id: 'w2', wo_number: 'WO-2', customer_name: 'Beta', owner_co: 'DCC', job_date: '2026-11-15',
  quoted_price: '4000', quoted_hours: '10', invoiced: null, labor_hours: '8', labor_cost: '320', hours_no_rate: '2',
  parts_cost: 0, expenses: 0, per_diem: 0, total_cost: '320', profit: null, margin_pct: null };
const noQuote = { wo_id: 'w3', wo_number: 'WO-3', customer_name: 'Gamma', owner_co: 'TCSS', job_date: '2026-10-02',
  quoted_price: null, quoted_hours: null, invoiced: 1200, labor_hours: 12, labor_cost: 1500, hours_no_rate: 0,
  parts_cost: 0, expenses: 0, per_diem: 0, total_cost: 1500, profit: -300, margin_pct: -25 };

const t = jp.jpCalcTotals([full, noInv, noQuote]);
ok(t.jobs === 3 && t.quotedJobs === 2 && t.invoicedJobs === 2, 'counts jobs, quoted jobs and invoiced jobs separately');
ok(near(t.invoiced, 11700), 'invoiced adds only jobs with an invoice (10,500 + 1,200)');
ok(near(t.quoted, 14000), 'quoted adds only jobs with a quote (string numbers read as numbers)');
ok(near(t.profit, 4400), 'profit = invoiced − cost, only on invoiced jobs (4,700 − 300); the un-invoiced job adds nothing');
ok(near(t.costOnInvoiced, 7300), 'cost of invoiced jobs leaves out the un-invoiced job');
ok(near(t.cost, 7620), 'total cost adds every job');
ok(t.margin === 37.6, 'margin = total profit ÷ total invoiced (4,400 / 11,700 = 37.6%)');
ok(t.hoursNoRate === 2, 'hours with no pay rate are counted and reported, not hidden');
ok(t.overHours === 1, 'over quoted hours: only WO-1 (50 vs 40 = +25%); WO-2 is under; WO-3 has no quote');

ok(jp.jpCalcHoursVar(full) === 25, 'hours vs quote +25%');
ok(jp.jpCalcHoursVar(noInv) === -20, 'hours vs quote −20%');
ok(jp.jpCalcHoursVar(noQuote) === null, 'no quoted hours → no variance (shown —, not 0)');
ok(jp.jpCalcQuotedVsCost(full) === 42, 'quoted price vs actual cost: (10,000 − 5,800)/10,000 = 42%');
ok(jp.jpCalcQuotedVsCost(noQuote) === null, 'no quote → no quoted-vs-cost');

ok(jp.jpCalcTotals([noInv]).margin === null, 'no invoiced jobs → margin is blank, never 0% or NaN');
ok(jp.jpCalcTotals([]).jobs === 0, 'an empty range works');

ok(jp.jpFilter([full, noInv, noQuote], { co: 'DCC' }).length === 1, 'company filter');
ok(jp.jpFilter([full, noInv, noQuote], { onlyInv: true }).length === 2, '"only jobs with an invoice" filter');
ok(jp.jpFilter([full, noInv, noQuote], { q: 'q-1' }).length === 1, 'search finds a quote number');
const byProfit = jp.jpSort([noInv, full, noQuote], 'profit', -1).map(r => r.wo_id).join(',');
ok(byProfit === 'w1,w3,w2', 'sort by profit high→low keeps blanks last (' + byProfit + ')');
const byCust = jp.jpSort([noQuote, full, noInv], 'customer_name', 1).map(r => r.wo_id).join(',');
ok(byCust === 'w1,w2,w3', 'sort by customer A→Z');
ok(jp.jpMoney(null) === '—' && jp.jpMoney(-300) === '−$300.00' && jp.jpMoney('1234.5') === '$1,234.50', 'money shows — for a missing side and a real minus sign');

// Wiring
const html = R('index.html'), q = R('js/quotes.js'), d = R('js/dispatch.js'), wt = R('js/worktracking.js'), src = R('js/jobprofit.js');
ok(/id="rpt-tabbtn-jobs"[^>]*>💲 Job Profit</.test(html) && /id="jp-host"/.test(html), 'Reports has the Job Profit tab and its host');
ok(/js\/jobprofit\.js\?v=r68\d/.test(html), 'jobprofit.js is loaded');
ok(/jobs:'rpt\.job_profit'/.test(q) && /renderJobProfitTab\(\)/.test(q), 'the tab is gated by rpt.job_profit and draws from the server report');
ok(!/kj-tbl|kj-total/.test(html + q), 'the old Job Performance tab (device copy, flat rate) is gone');
ok(/key:'rpt\.job_profit'[^\n]*owner:1,manager:1,back_office:0/.test(d) && !/key:'rpt\.jobs'/.test(d), 'matrix: rpt.job_profit owner + manager by default; rpt.jobs retired');
ok(/_sb\.rpc\('job_profit_report'/.test(src) && /\.range\(/.test(src), 'reads the server function page by page (rule 216)');
ok(/hasPermission\('rpt\.job_profit'\)/.test(src), 'the report checks the same key the server checks');
ok(/id="s-job-burden"/.test(html) && /jobCostBurdenPct:/.test(wt) && /sv\('s-job-burden'/.test(wt), 'Settings has the labor burden % box (load + save)');
ok(/Burden % is not set/.test(jp.jpLaborLine(null, null)) && /pay rate from Team/.test(jp.jpLaborLine(null, null)), 'no average, no burden → says labor uses Team pay rates and burden is not set');
ok(/\$40\.00\/h/.test(jp.jpLaborLine(40, null)) && /No burden % added/.test(jp.jpLaborLine(40, null)), 'average set → says every hour costs the average, no burden added');
ok(/\$40\.00\/h/.test(jp.jpLaborLine(40, 20)) && /20%<\/strong> burden/.test(jp.jpLaborLine(40, 20)), 'average + burden → says both');
ok(/id="s-job-avgrate"/.test(html) && /jobCostAvgRate:/.test(wt) && /sv\('s-job-avgrate'/.test(wt) && /'s-job-avgrate'/.test(R('js/settingsave.js')), 'Settings has the average labor cost box (load + save + unsaved-changes tracking)');
ok(!/modal-closeout/.test(html) && !/function saveCloseout|function openCloseout|job\.closeout/.test(wt + d), 'the Close Out form, its button and its key are gone');

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
