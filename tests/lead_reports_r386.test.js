// r386 — Leads slice 4f: Reports view. Numbers come from lead_report() (verified against a hand count by the self-undoing
// DB test on staging: $1,300 = $1,000 + $300 pre-tax, the void $500 ignored, 2 won / 2 lost / 50%, tech sees only his own).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const leads = R('js/leads.js'), html = R('index.html');
const sqlPath = __dirname + '/../migrations/r386-lead-report-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r386 lead reports ──');
var _ld = { co: 'TCSS', pipe: 'P', settings: [{ owner_co: 'TCSS', time_zone: 'America/New_York' }], leads: [], view: 'reports', status: 'open', drill: null }, drawn = 0, csv = null;
function _ldDraw(){ drawn++; }
function _ldToday(){ return '2026-12-05'; }
function _ldPerson(id){ return { p1: 'Ann', p2: 'Bo' }[id] || ''; }
function coShortName(c){ return c; }
function downloadCSV(name, rows){ csv = { name: name, rows: rows }; }
function _ldcToast(){}
['_ldcEsc','_ldLocalDay','_ldRepDefaults','_ldUSD','_ldRate','_ldReportHTML','ldDrill','ldClearDrill','ldReportCsv']
  .forEach(n => eval(fn(leads, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));

var r = _ldRepDefaults();
ok('default period: from the 1st of the month two months back, to today', r.from === '2026-10-01' && r.to === '2026-12-05');
var D = { company: 'TCSS', from: '2026-10-01', to: '2026-12-05', can_money: true,
  results: { created: 5, won: 2, lost: 2, win_rate: 50, avg_days_to_win: 3.5 }, invoiced: { total: 1300, invoices: 2, leads: 2 },
  pipeline_now: [{ stage_id: 's1', label: 'New', count: 1, est: 2000 }],
  by_source: [{ id: 'src1', label: 'Referral', created: 2, won: 1, lost: 1, invoiced: 1000 }, { id: null, label: '(no source)', created: 3, won: 1, lost: 1, invoiced: 300 }],
  by_person: [{ id: 'p1', created: 4, won: 1, lost: 2, invoiced: 1000 }],
  lost_reasons: [{ id: 'r1', label: 'Price', count: 1 }, { id: null, label: 'Not picked yet', count: 1 }] };
var h = _ldReportHTML(D);
ok('headline cards: created, won, lost, win rate, days to win, invoiced (pre-tax)', /Leads created/.test(h) && />50%</.test(h) && />3\.5 d</.test(h) && />\$1,300</.test(h) && /2 invoice\(s\), 2 lead\(s\) · pre-tax/.test(h));
ok('win rate per row = won ÷ (won + lost); nothing closed → "—"', _ldRate(1, 1) === '50%' && _ldRate(2, 1) === '66.7%' && _ldRate(0, 0) === '—');
ok('the estimate is labelled as an estimate, not money', /The estimate typed on each lead — not money/.test(h));
ok('"Not picked yet" lost reasons are flagged ⚠', /⚠ Not picked yet/.test(h));
var h2 = _ldReportHTML(Object.assign({}, D, { can_money: false, invoiced: null }));
ok('no invoice access → every $ figure shows "—" (never a misleading $0)', !/\$1,300|\$1,000|\$300/.test(h2) && /needs invoice access/.test(h2) && /\$2,000/.test(h2));

// drill-down: a report row → the List view with only those leads
_ld.leads = [
  { id: 'a', status: 'open', stage_id: 's1', source_id: 'src1', assigned_to: 'p1' },
  { id: 'b', status: 'lost', lost_reason_id: null, stage_changed_at: '2026-11-20T10:00:00Z', assigned_to: 'p2' },
  { id: 'c', status: 'lost', lost_reason_id: null, stage_changed_at: '2026-09-01T10:00:00Z', assigned_to: 'p2' },
  { id: 'd', status: 'won', source_id: null, assigned_to: 'p1' }];
ldDrill('reason', null, 'Not picked yet');
ok('lost-reason row → List, Lost filter, only leads lost IN the report period', _ld.view === 'list' && _ld.status === 'lost' && _ld.leads.filter(_ld.drill.test).map(x => x.id).join() === 'b');
ldDrill('source', null, '(no source)');
ok('"(no source)" row matches leads without a source', _ld.leads.filter(_ld.drill.test).map(x => x.id).join() === 'b,c,d' && _ld.status === 'all');
_ld.rep.person = 'p1'; ldDrill('stage', 's1', 'New');
ok('the report\'s Person filter carries into the drill-down', _ld.leads.filter(_ld.drill.test).map(x => x.id).join() === 'a' && _ld.status === 'open');
ldClearDrill(); ok('✕ clears the drill-down', _ld.drill === null);
ok('days follow the company time zone: 8:51 PM New York on Dec 5 is Dec 5, not UTC Dec 6', _ldLocalDay('2026-12-06T01:51:00Z') === '2026-12-05');
csv = null; _ld.repData = null; ldReportCsv(); ok('CSV before any report has run does nothing', csv === null);

_ld.repData = D; ldReportCsv();
var flat = csv && csv.rows.map(x => x.join('|')).join('\n');
ok('CSV: company + period in the file name and every table in the file', csv && csv.name === 'lead-report-TCSS-2026-10-01-to-2026-12-05.csv' && /Invoiced from leads \(pre-tax\)\|1300/.test(flat) && /Referral\|2\|1\|1\|1000/.test(flat) && /Ann\|4\|1\|2\|1000/.test(flat) && /Not picked yet\|1/.test(flat));
_ld.repData = Object.assign({}, D, { can_money: false, invoiced: null }); ldReportCsv();
ok('CSV without invoice access leaves money out', !/1300|Invoiced from leads/.test(csv.rows.map(x => x.join('|')).join('\n')));

// wiring
ok('the Leads page has a 📊 Reports view next to Board / List', /\['board', 'list', 'reports'\]/.test(leads) && /'📊 Reports'/.test(leads));
ok('the report calls the ONE database function with company, dates, pipeline, person', /_sb\.rpc\('lead_report', \{ p_co: _ld\.co, p_from: r\.from, p_to: r\.to, p_pipeline: _ld\.pipe \|\| null, p_person: r\.person \|\| null \}\)/.test(leads));
ok('a background redraw never re-runs the report (only Run / opening the view)', /if \(_ld\.view === 'reports'\) return; v\.innerHTML = _ldViewHTML\(\);/.test(leads));
ok('changing view / company / pipeline ends a drill-down', /function ldSetView\(v\)\{ _ld\.view = v; _ld\.drill = null;/.test(leads) && /function ldSetCo\(c\)\{ _ld\.co = c; _ld\.drill = null;/.test(leads) && /function ldSetPipe\(p\)\{ _ld\.pipe = p; _ld\.drill = null;/.test(leads));
var names = ['_ldRepDefaults','_ldReportShellHTML','ldRunReport','_ldUSD','_ldRate','_ldReportHTML','ldDrill','ldClearDrill','ldReportCsv','_ldViewHTML'];
var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
ok('every new global function is declared exactly once (rule 69)', names.every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));
ok('no company code hardwired in the report code (rule 58)', !/['"](TCSS|DCC)['"]/.test(leads.slice(leads.indexOf('// r386 (step 4f)'))));

if (sql) {
  ok('SQL file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
  ok('security invoker (counts only what the caller may see) and read-only', /security invoker/.test(sql) && !/\b(insert|update|delete)\s+(into|from)?\s*public\./i.test(sql.replace(/--.*$/gm, '')));
  ok('money = pre-tax subtotal of NON-void invoices of the lead\'s quotes / work orders', /coalesce\(nullif\(i\.data->>'subtotal',''\)::numeric, nullif\(i\.data->>'total',''\)::numeric, 0\)/.test(sql) && /<> 'void'/.test(sql) && /i\.data->>'woId'/.test(sql) && /i\.data->>'quoteId'/.test(sql));
  ok('$ only for people with the Invoices page, with the matrix default roles', /app_perm_or_default\('page\.invoices', array\['owner','manager','back_office'\]\)/.test(sql));
  ok('won / lost by the close date; money by invoice date', /\(stage_changed_at at time zone \(select z from tz\)\)::date between p_from and p_to/.test(sql) && /where d between p_from and p_to/.test(sql));
  ok('days are counted in the company time zone from Settings → Leads, never UTC', /tz as \(select coalesce\(\(select time_zone from public\.lead_settings where owner_co = p_co limit 1\), 'UTC'\) as z\)/.test(sql) && !/created_at::date|stage_changed_at::date/.test(sql));
  ok('anonymous visitors cannot call it', /revoke all on function public\.lead_report\(text,date,date,uuid,uuid\) from public, anon;/.test(sql));
} else console.log('  (SQL file not shipped here — database checks skipped)');
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
