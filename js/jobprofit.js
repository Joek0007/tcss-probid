// r682 — Job Profit report (Reports → Job Profit). Management view: what each job was quoted, what we invoiced, what it
// cost (labor = hours × each tech's pay rate × (1 + burden %), parts used/received, expenses not flagged, per diem), and
// the profit and margin. Every number comes from ONE server function, job_profit_report(from, to), which adds up every
// work order in the range (rule 214) and is guarded by the matrix key rpt.job_profit. A side that doesn't exist (no quote,
// no invoice) is shown as "—", never $0. Pure maths lives in jpCalc* so the test runs the real code (rule 205).
'use strict';

var _jp = { rows: null, loading: false, err: '', sort: 'job_date', dir: -1, from: '', to: '', co: '', q: '', onlyInv: false, burden: null, avg: null, show: 200 };   // show: rows drawn (rule 225: big lists in pieces)

function jpCanView(){ return (typeof hasPermission !== 'function') || hasPermission('rpt.job_profit'); }

function jpMoney(v){
  if (v === null || v === undefined || v === '' || isNaN(Number(v))) return '—';
  var n = Number(v), s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 ? '−$' : '$') + s;
}
function jpNum(v){ return (v === null || v === undefined || v === '') ? null : Number(v); }

// Totals over the rows shown. A total adds only rows that HAVE that number (an un-invoiced job adds nothing to
// "Invoiced" and nothing to "Profit"); margin = total profit ÷ total invoiced over the same invoiced rows.
function jpCalcTotals(rows){
  var t = { jobs: rows.length, invoicedJobs: 0, quotedJobs: 0, invoiced: 0, quoted: 0, cost: 0, costOnInvoiced: 0,
            profit: 0, margin: null, overHours: 0, hoursNoRate: 0, laborHours: 0 };
  rows.forEach(function(r){
    var inv = jpNum(r.invoiced), q = jpNum(r.quoted_price), c = jpNum(r.total_cost) || 0;
    t.cost += c; t.laborHours += jpNum(r.labor_hours) || 0; t.hoursNoRate += jpNum(r.hours_no_rate) || 0;
    if (q !== null) { t.quotedJobs++; t.quoted += q; }
    if (inv !== null) { t.invoicedJobs++; t.invoiced += inv; t.costOnInvoiced += c; t.profit += inv - c; }
    if (jpCalcHoursOver(r)) t.overHours++;
  });
  t.margin = t.invoiced !== 0 ? Math.round(t.profit / t.invoiced * 1000) / 10 : null;
  ['invoiced','quoted','cost','costOnInvoiced','profit','laborHours','hoursNoRate'].forEach(function(k){ t[k] = Math.round(t[k] * 100) / 100; });
  return t;
}
// Hours over the quote by more than 10% (only when both numbers exist)
function jpCalcHoursOver(r){
  var qh = jpNum(r.quoted_hours), ah = jpNum(r.labor_hours);
  return qh !== null && qh > 0 && ah !== null && ah > qh * 1.1;
}
function jpCalcHoursVar(r){
  var qh = jpNum(r.quoted_hours), ah = jpNum(r.labor_hours);
  if (qh === null || !(qh > 0) || ah === null) return null;
  return Math.round((ah - qh) / qh * 1000) / 10;
}
// The quoted margin of the price we quoted vs. what the job actually cost (null without a quote)
function jpCalcQuotedVsCost(r){
  var q = jpNum(r.quoted_price), c = jpNum(r.total_cost);
  if (q === null || !(q > 0) || c === null) return null;
  return Math.round((q - c) / q * 1000) / 10;
}
function jpFilter(rows, f){
  var q = String(f.q || '').toLowerCase().trim();
  return rows.filter(function(r){
    if (f.co && String(r.owner_co || '') !== f.co) return false;
    if (f.onlyInv && jpNum(r.invoiced) === null) return false;
    if (q && (String(r.customer_name || '') + ' ' + String(r.wo_number || '') + ' ' + String(r.quote_number || '')).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
}
var _jpCollator = (typeof Intl !== 'undefined' && Intl.Collator) ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }) : { compare: function(a, b){ return a < b ? -1 : a > b ? 1 : 0; } };   // one collator: localeCompare per pair took ~1 s on 6,700 rows
function jpSort(rows, key, dir){
  return rows.slice().sort(function(a, b){
    var x = a[key], y = b[key];
    if (key === 'hours_var') { x = jpCalcHoursVar(a); y = jpCalcHoursVar(b); }
    var xn = (x === null || x === undefined || x === ''), yn = (y === null || y === undefined || y === '');
    if (xn && yn) return 0; if (xn) return 1; if (yn) return -1;   // blanks always last
    var textKey = { customer_name: 1, wo_number: 1, status: 1, job_date: 1, owner_co: 1 }[key];
    if (!textKey) return (Number(x) - Number(y)) * dir;
    return _jpCollator.compare(String(x), String(y)) * dir;
  });
}

function _jpDefaultRange(){
  var d = new Date(), to = d.toISOString().slice(0, 10);
  var f = new Date(d.getFullYear(), d.getMonth() - 11, 1).toISOString().slice(0, 10);   // last 12 months
  return { from: f, to: to };
}

async function jpLoad(){
  if (!jpCanView()) { _jp.err = 'You do not have permission to see the Job Profit report.'; jpRender(); return; }
  if (typeof _sb === 'undefined' || !_sb) { _jp.err = 'Not connected — the Job Profit report needs the server.'; jpRender(); return; }
  if (!_jp.from && !_jp.to) { var r0 = _jpDefaultRange(); _jp.from = r0.from; _jp.to = r0.to; }
  _jp.loading = true; _jp.err = ''; jpRender();
  try {
    var all = [], page = 0, size = 1000;
    for (;;) {   // rule 216: a set-returning rpc is read page by page
      var res = await _sb.rpc('job_profit_report', { p_from: _jp.from || null, p_to: _jp.to || null })
        .order('wo_id', { ascending: true }).range(page * size, page * size + size - 1);
      if (res.error) throw res.error;
      all = all.concat(res.data || []);
      if (!res.data || res.data.length < size) break;
      page++;
    }
    _jp.rows = all; _jp.loadedAt = Date.now();
    _jp.burden = all.length ? jpNum(all[0].burden_pct) : _jpBurdenFromSettings();
    _jp.avg = all.length ? jpNum(all[0].avg_rate) : _jpSetNum('jobCostAvgRate');   // r683: company-wide labor cost per hour
  } catch (e) {
    _jp.rows = null;
    _jp.err = (e && (e.code === '42501' || /permission/i.test(e.message || ''))) ? 'You do not have permission to see the Job Profit report.'
      : 'Could not load the Job Profit report: ' + ((e && e.message) || e);
  }
  _jp.loading = false; jpRender();
}
function _jpSetNum(k){ var v = (typeof DB !== 'undefined' && DB.settings) ? DB.settings[k] : null; return (v === null || v === undefined || v === '' || isNaN(Number(v)) || Number(v) <= 0) ? null : Number(v); }
function _jpBurdenFromSettings(){
  var v = (typeof DB !== 'undefined' && DB.settings) ? DB.settings.jobCostBurdenPct : null;
  return (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Number(v);
}

function jpSetSort(k){ _jp.show = 200; if (_jp.sort === k) _jp.dir = -_jp.dir; else { _jp.sort = k; _jp.dir = (k === 'customer_name' || k === 'wo_number') ? 1 : -1; } jpRender(); }
function jpApplyFilters(){
  var g = function(id){ var el = document.getElementById(id); return el ? el.value : ''; };
  var nf = g('jp-from'), nt = g('jp-to');
  _jp.co = g('jp-co'); _jp.q = g('jp-q'); _jp.show = 200;
  _jp.focus = (document.activeElement && document.activeElement.id === 'jp-q') ? 'jp-q' : '';   // keep typing in the search box after a redraw
  var cb = document.getElementById('jp-onlyinv'); _jp.onlyInv = !!(cb && cb.checked);
  if (nf !== _jp.from || nt !== _jp.to) { _jp.from = nf; _jp.to = nt; jpLoad(); return; }
  jpRender();
}
function jpShowMore(){ _jp.show += 500; jpRender(); }
function jpOpenWO(id){ if (typeof openWorkOrder === 'function') openWorkOrder(id); }

function jpRender(){
  var host = document.getElementById('jp-host'); if (!host) return;
  var esc = (typeof escHtml === 'function') ? escHtml : function(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]; }); };
  if (!jpCanView()) { host.innerHTML = '<div class="card" style="padding:16px">You do not have permission to see the Job Profit report.</div>'; return; }
  var cos = {}; (_jp.rows || []).forEach(function(r){ if (r.owner_co) cos[r.owner_co] = 1; });
  var h = '';
  h += '<div class="card" style="padding:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">' +
    '<label style="font-size:12px">From<br><input type="date" id="jp-from" value="' + esc(_jp.from) + '" onchange="jpApplyFilters()"></label>' +
    '<label style="font-size:12px">To<br><input type="date" id="jp-to" value="' + esc(_jp.to) + '" onchange="jpApplyFilters()"></label>' +
    '<label style="font-size:12px">Company<br><select id="jp-co" onchange="jpApplyFilters()"><option value="">All</option>' +
      Object.keys(cos).sort().map(function(c){ return '<option' + (c === _jp.co ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
    '<label style="font-size:12px;flex:1;min-width:180px">Customer / WO / quote<br><input type="search" id="jp-q" value="' + esc(_jp.q) + '" oninput="jpApplyFilters()" placeholder="Search" style="width:100%"></label>' +
    '<label style="font-size:12px;display:flex;gap:6px;align-items:center"><input type="checkbox" id="jp-onlyinv" style="min-height:0;width:16px;height:16px;margin:0"' + (_jp.onlyInv ? ' checked' : '') + ' onchange="jpApplyFilters()"> Only jobs with an invoice</label>' +
    '<button class="btn btn-secondary btn-sm" onclick="jpLoad()">↻ Refresh</button></div>';
  h += '<div style="font-size:11.5px;color:var(--text-muted,#666);margin:4px 2px 8px">Date = the work order\'s closed date, else its created date. Prices are before tax.</div>';
  h += jpLaborLine(_jp.avg, _jp.burden);
  if (_jp.loading) { host.innerHTML = h + '<div class="card" style="padding:16px">Loading every job in the range…</div>'; return; }
  if (_jp.err) { host.innerHTML = h + '<div class="card" style="padding:16px;color:#c62828">' + esc(_jp.err) + '</div>'; return; }
  if (!_jp.rows) { host.innerHTML = h; return; }

  var rows = jpSort(jpFilter(_jp.rows, _jp), _jp.sort, _jp.dir), t = jpCalcTotals(rows);
  h += '<div class="kpi-grid">' +
    '<div class="kpi-card"><div class="kpi-val">' + t.jobs + '</div><div class="kpi-lbl">Jobs (' + t.quotedJobs + ' quoted · ' + t.invoicedJobs + ' invoiced)</div></div>' +
    '<div class="kpi-card teal"><div class="kpi-val">' + jpMoney(t.invoiced) + '</div><div class="kpi-lbl">Invoiced</div></div>' +
    '<div class="kpi-card orange"><div class="kpi-val">' + jpMoney(t.costOnInvoiced) + '</div><div class="kpi-lbl">Cost of invoiced jobs</div></div>' +
    '<div class="kpi-card ' + (t.profit < 0 ? 'red' : 'green') + '"><div class="kpi-val">' + jpMoney(t.profit) + '</div><div class="kpi-lbl">Profit (invoiced jobs)</div></div>' +
    '<div class="kpi-card"><div class="kpi-val">' + (t.margin === null ? '—' : t.margin + '%') + '</div><div class="kpi-lbl">Margin</div></div>' +
    '<div class="kpi-card red"><div class="kpi-val">' + t.overHours + '</div><div class="kpi-lbl">Over quoted hours (&gt;10%)</div></div></div>';
  if (t.hoursNoRate > 0) h += '<div style="font-size:12px;color:#c62828;margin:0 2px 8px">⚠ ' + t.hoursNoRate + ' h are on people with no pay rate in Team, so they are not priced. Add their rate in Team to count them.</div>';

  var col = function(k, label, right){ var on = _jp.sort === k; return '<th style="cursor:pointer;white-space:nowrap' + (right ? ';text-align:right' : '') + '" onclick="jpSetSort(\'' + k + '\')">' + label + (on ? (_jp.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; };
  h += '<div class="card" style="overflow-x:auto"><table class="jp-table"><thead><tr>' +
    col('wo_number', 'WO') + col('customer_name', 'Customer') + col('job_date', 'Date') +
    col('quoted_price', 'Quoted', 1) + col('invoiced', 'Invoiced', 1) +
    col('labor_cost', 'Labor', 1) + col('parts_cost', 'Parts', 1) + col('expenses', 'Expenses', 1) + col('per_diem', 'Per diem', 1) +
    col('total_cost', 'Total cost', 1) + col('profit', 'Profit', 1) + col('margin_pct', 'Margin', 1) +
    col('labor_hours', 'Hrs', 1) + col('hours_var', 'vs quote', 1) + '</tr></thead><tbody>';
  if (!rows.length) h += '<tr><td colspan="14" style="text-align:center;padding:16px;color:var(--text-muted,#666)">No jobs with a quote, invoice or cost in this range.</td></tr>';
  rows.slice(0, _jp.show).forEach(function(r){
    var p = jpNum(r.profit), m = jpNum(r.margin_pct), hv = jpCalcHoursVar(r), qvc = jpCalcQuotedVsCost(r);
    var mCol = m === null ? '' : (m < 0 ? '#c62828' : (m < 20 ? '#e65100' : '#2e7d32'));
    h += '<tr style="cursor:pointer" onclick="jpOpenWO(\'' + esc(r.wo_id).replace(/'/g, '') + '\')" title="Open the work order">' +
      '<td style="font-weight:700;font-size:12px;white-space:nowrap">' + esc(r.wo_number || r.wo_id) + (r.quote_number ? '<div style="font-weight:400;font-size:10.5px;color:var(--text-muted,#666)">' + esc(r.quote_number) + '</div>' : '') + '</td>' +
      '<td style="font-size:12px">' + esc(r.customer_name || '') + '</td>' +
      '<td style="font-size:12px;white-space:nowrap">' + esc(r.job_date || '') + '</td>' +
      '<td style="text-align:right">' + jpMoney(r.quoted_price) + (qvc !== null ? '<div style="font-size:10.5px;color:var(--text-muted,#666)" title="Quoted price vs. what the job actually cost">' + qvc + '% vs cost</div>' : '') + '</td>' +
      '<td style="text-align:right">' + jpMoney(r.invoiced) + '</td>' +
      '<td style="text-align:right">' + jpMoney(r.labor_cost) + (jpNum(r.hours_no_rate) > 0 ? '<div style="font-size:10.5px;color:#c62828">' + r.hours_no_rate + ' h no rate</div>' : '') + '</td>' +
      '<td style="text-align:right">' + jpMoney(r.parts_cost) + '</td>' +
      '<td style="text-align:right">' + jpMoney(r.expenses) + '</td>' +
      '<td style="text-align:right">' + jpMoney(r.per_diem) + '</td>' +
      '<td style="text-align:right;font-weight:600">' + jpMoney(r.total_cost) + '</td>' +
      '<td style="text-align:right;font-weight:700;color:' + (p === null ? 'inherit' : (p < 0 ? '#c62828' : '#2e7d32')) + '">' + jpMoney(r.profit) + '</td>' +
      '<td style="text-align:right;font-weight:700;color:' + mCol + '">' + (m === null ? '—' : m + '%') + '</td>' +
      '<td style="text-align:right">' + (jpNum(r.labor_hours) || 0).toFixed(1) + (jpNum(r.quoted_hours) ? '<div style="font-size:10.5px;color:var(--text-muted,#666)">of ' + Number(r.quoted_hours).toFixed(1) + '</div>' : '') + '</td>' +
      '<td style="text-align:right;color:' + (hv === null ? 'inherit' : (hv > 10 ? '#c62828' : (hv < -5 ? '#2e7d32' : '#e65100'))) + '">' + (hv === null ? '—' : (hv > 0 ? '+' : '') + hv + '%') + '</td></tr>';
  });
  if (rows.length) {
    h += '<tr style="font-weight:700;border-top:2px solid var(--border,#ccc)"><td colspan="3">Totals (' + t.jobs + ' jobs)</td>' +
      '<td style="text-align:right">' + (t.quotedJobs ? jpMoney(t.quoted) : '—') + '</td>' +
      '<td style="text-align:right">' + (t.invoicedJobs ? jpMoney(t.invoiced) : '—') + '</td>' +
      '<td colspan="4"></td><td style="text-align:right">' + jpMoney(t.cost) + '</td>' +
      '<td style="text-align:right">' + (t.invoicedJobs ? jpMoney(t.profit) : '—') + '</td>' +
      '<td style="text-align:right">' + (t.margin === null ? '—' : t.margin + '%') + '</td>' +
      '<td style="text-align:right">' + t.laborHours.toFixed(1) + '</td><td></td></tr>';
  }
  h += '</tbody></table>';
  if (rows.length > _jp.show) h += '<div style="text-align:center;padding:10px"><button class="btn btn-outline btn-sm" onclick="jpShowMore()">Show more (' + _jp.show + ' of ' + rows.length + ' shown; totals count all ' + rows.length + ')</button></div>';
  h += '</div>';
  h += '<div style="font-size:11.5px;color:var(--text-muted,#666);margin:6px 2px">Profit and margin are shown only for jobs with an invoice. Parts count when used or received; expenses count unless flagged. A "—" means that side doesn\'t exist (no quote, no invoice), not $0. Click a row to open the work order.</div>';
  host.innerHTML = h;
  if (_jp.focus) { var fe = document.getElementById(_jp.focus); if (fe) { fe.focus(); try { fe.setSelectionRange(fe.value.length, fe.value.length); } catch (e) {} } _jp.focus = ''; }
}

// What labor cost is made of, said in plain words above the numbers (r683). avg = company-wide $/h or null; burden = % or null.
function jpLaborLine(avg, burden){
  var link = '<a href="#" onclick="if(typeof showPage===\'function\'){showPage(\'settings\');}return false;">Settings → Company</a>';
  if (avg !== null && avg !== undefined) {
    return '<div style="font-size:12px;margin:0 2px 8px">Labor cost = hours × <strong>' + jpMoney(avg) + '/h</strong> (company average' +
      (burden !== null && burden !== undefined ? ') + <strong>' + burden + '%</strong> burden.' : '). No burden % added.') +
      ' Change either in ' + link + '.</div>';
  }
  var warn = '<div class="card" style="padding:10px 12px;border-left:4px solid #e65100;background:rgba(230,81,0,.07);font-size:13px">⚠ <strong>Labor uses each tech\'s pay rate from Team.</strong> ' +
    'If those rates aren\'t real, set one <strong>average labor cost per hour</strong> in ' + link + ' and every hour will use it.';
  if (burden === null || burden === undefined) warn += ' Burden % is not set either, so taxes, insurance and benefits aren\'t counted.';
  else warn += ' A <strong>' + burden + '%</strong> burden is added on top.';
  return warn + '</div>';
}

// Called by renderReports() for the 'jobs' tab
function renderJobProfitTab(){
  // first open, or the numbers are over a minute old (e.g. the burden % was just changed in Settings) → ask the server again
  if (!_jp.loading && (_jp.rows === null && !_jp.err || (_jp.loadedAt && Date.now() - _jp.loadedAt > 60000))) { jpLoad(); return; }
  jpRender();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { jpLaborLine: jpLaborLine, jpCalcTotals: jpCalcTotals, jpCalcHoursVar: jpCalcHoursVar, jpCalcHoursOver: jpCalcHoursOver,
    jpCalcQuotedVsCost: jpCalcQuotedVsCost, jpFilter: jpFilter, jpSort: jpSort, jpMoney: jpMoney };
}
